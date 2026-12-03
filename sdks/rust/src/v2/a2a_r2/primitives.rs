//! The building blocks of `dcp-a2a/r2` (docs/proposals/a2a-handshake-r2 § 5, § 6, § 9, § 10): encodings, the
//! labeled HKDF, the transcript hash, X-Wing with the two DCP checks, AES-256-GCM, the key schedule, and the
//! record nonce and AAD. Everything here is deterministic: randomness comes from the caller.

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use curve25519_dalek::montgomery::MontgomeryPoint;
use fips203::ml_kem_768;
use fips203::traits::{Decaps, Encaps, KeyGen, SerDes};
use hkdf::Hkdf;
use hmac::{Hmac, Mac};
use serde_json::Value;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use zeroize::{Zeroize, Zeroizing};

use crate::v2::canonicalize::canonicalize_v2;
use crate::v2::session_nonce::{parse_rfc3339_millis, rfc3339_from_millis};
use crate::v2::v1_ingress::{ingest_json_unit, parse_json_unit, JsonUnitIngress};
use crate::v2::verify_bundle::canonical_b64;

pub(crate) const XWING_PUBLIC_KEY_BYTES: usize = 1216;
pub(crate) const XWING_CIPHERTEXT_BYTES: usize = 1120;
pub(crate) const XWING_SEED_BYTES: usize = 32;
pub(crate) const XWING_ENCAPSULATION_SEED_BYTES: usize = 64;
const ML_KEM_EK_BYTES: usize = ml_kem_768::EK_LEN; // 1184
const ML_KEM_CT_BYTES: usize = ml_kem_768::CT_LEN; // 1088

const LABEL_PREFIX: &[u8] = b"dcp-a2a-r2 ";
const TRANSCRIPT_LABEL: &[u8] = b"dcp-a2a-r2 transcript";
const RECORD_LABEL: &[u8] = b"dcp-a2a-r2 record";
const REKEY_LABEL: &[u8] = b"dcp-a2a-r2 rekey";
/// The X-Wing combiner label, `\.//^\`.
const XWING_LABEL: [u8; 6] = [0x5c, 0x2e, 0x2f, 0x2f, 0x5e, 0x5c];

/// The labels of the key schedule, without the prefix.
#[cfg(test)]
pub(crate) const R2_HKDF_LABELS: [&str; 9] = [
    "i hs traffic",
    "r hs traffic",
    "derived",
    "i ap traffic",
    "r ap traffic",
    "session id",
    "key",
    "iv",
    "finished",
];

/// A 32-byte secret, erased when dropped.
pub(crate) type Secret = Zeroizing<[u8; 32]>;

// ── Encodings ──

pub(crate) fn b64(bytes: &[u8]) -> String {
    BASE64.encode(bytes)
}

/// The length of the padded base64 of `n` bytes.
pub(crate) const fn b64_len(n: usize) -> usize {
    n.div_ceil(3) * 4
}

/// The bytes of a canonical padded base64 string of exactly `length` bytes (any length when None). The
/// string's length is checked before anything is decoded.
pub(crate) fn canonical_base64(value: &Value, length: Option<usize>) -> Option<Vec<u8>> {
    let s = value.as_str()?;
    if length.is_some_and(|n| s.len() != b64_len(n)) {
        return None;
    }
    canonical_b64(s).filter(|bytes| length.is_none_or(|n| bytes.len() == n))
}

/// 64 lowercase hexadecimal characters.
pub(crate) fn is_lower_hex64(value: &Value) -> bool {
    value
        .as_str()
        .is_some_and(|s| s.len() == 64 && s.bytes().all(|c| matches!(c, b'0'..=b'9' | b'a'..=b'f')))
}

/// `C(x)`: the `dcp-jcs-v1` canonical UTF-8 bytes of a JSON value (an error for a value outside the
/// profile, such as a fraction).
pub(crate) fn canonical_bytes(value: &Value) -> Result<Vec<u8>, String> {
    canonicalize_v2(value).map(String::into_bytes)
}

pub(crate) fn sha256(parts: &[&[u8]]) -> [u8; 32] {
    let mut h = Sha256::new();
    for p in parts {
        h.update(p);
    }
    h.finalize().into()
}

/// Constant-time equality of two byte strings (false, without comparing, when the lengths differ).
pub(crate) fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && bool::from(a.ct_eq(b))
}

/// One message from its bytes: the size first, then the SDK's bytes ingress (scanner, portable integers,
/// parser comparison). The parsed value and its canonical bytes, or None.
pub(crate) fn ingest_message(bytes: &[u8], max_bytes: usize) -> Option<(Value, Vec<u8>)> {
    if bytes.len() > max_bytes {
        return None;
    }
    match ingest_json_unit(bytes, parse_json_unit) {
        Ok(JsonUnitIngress::Accepted {
            value, canonical, ..
        }) => Some((value, canonical)),
        _ => None,
    }
}

/// An instant as RFC 3339 UTC with whole seconds (`2026-12-01T10:00:00Z`), rounded down.
pub(crate) fn rfc3339_seconds(ms: i64) -> String {
    let full = rfc3339_from_millis(ms.div_euclid(1000) * 1000);
    format!("{}Z", &full[..19])
}

/// RFC 3339 in UTC with the `Z` designator, fractional seconds allowed (1–9 digits), not `+00:00` (contract
/// § 12.1): the instant in milliseconds, or None.
pub(crate) fn parse_rfc3339_utc(value: &str) -> Option<i64> {
    let b = value.as_bytes();
    let digits =
        |r: std::ops::Range<usize>| b.get(r).is_some_and(|d| d.iter().all(u8::is_ascii_digit));
    let shape = b.len() >= 20
        && digits(0..4)
        && b[4] == b'-'
        && digits(5..7)
        && b[7] == b'-'
        && digits(8..10)
        && b[10] == b'T'
        && digits(11..13)
        && b[13] == b':'
        && digits(14..16)
        && b[16] == b':'
        && digits(17..19)
        && b[b.len() - 1] == b'Z'
        && match b.len() - 20 {
            0 => true,
            n => (2..=10).contains(&n) && b[19] == b'.' && digits(20..b.len() - 1),
        };
    if shape {
        parse_rfc3339_millis(value)
    } else {
        None
    }
}

// ── HKDF-SHA256 with labels (§ 6.2) ──

/// HKDF-Extract(salt, ikm) = HMAC-SHA256(salt, ikm).
pub(crate) fn hkdf_extract(salt: &[u8], ikm: &[u8]) -> Secret {
    let (mut prk, _) = Hkdf::<Sha256>::extract(Some(salt), ikm);
    let mut out = Zeroizing::new([0u8; 32]);
    out.copy_from_slice(&prk);
    prk.as_mut_slice().zeroize();
    out
}

/// HKDF-Expand(prk, info, length), 1 ≤ length ≤ 255·32 (an invariant of every caller here).
pub(crate) fn hkdf_expand(prk: &[u8], info: &[u8], length: usize) -> Zeroizing<Vec<u8>> {
    let hk = Hkdf::<Sha256>::from_prk(prk).expect("every pseudorandom key here is 32 bytes");
    let mut out = Zeroizing::new(vec![0u8; length]);
    hk.expand(info, &mut out)
        .expect("every length here is at most 255 · 32");
    out
}

/// `u16be(N) ∥ u8(len(P ∥ L)) ∥ P ∥ L ∥ u8(len(Ctx)) ∥ Ctx`, with P = "dcp-a2a-r2 ".
pub(crate) fn hkdf_label_info(label: &str, context: &[u8], length: usize) -> Vec<u8> {
    let full_len = LABEL_PREFIX.len() + label.len();
    assert!(
        full_len <= 255 && context.len() <= 255 && length <= 0xffff,
        "HKDF label too long"
    );
    let mut info = Vec::with_capacity(4 + full_len + context.len());
    info.extend_from_slice(&(length as u16).to_be_bytes());
    info.push(full_len as u8);
    info.extend_from_slice(LABEL_PREFIX);
    info.extend_from_slice(label.as_bytes());
    info.push(context.len() as u8);
    info.extend_from_slice(context);
    info
}

pub(crate) fn hkdf_expand_label(
    secret: &[u8],
    label: &str,
    context: &[u8],
    length: usize,
) -> Zeroizing<Vec<u8>> {
    hkdf_expand(secret, &hkdf_label_info(label, context, length), length)
}

fn secret32(bytes: &[u8]) -> Secret {
    let mut out = Zeroizing::new([0u8; 32]);
    out.copy_from_slice(bytes);
    out
}

/// Derive-Secret(S, L, TH) = HKDF-Expand-Label(S, L, TH, 32).
pub(crate) fn derive_secret(secret: &[u8], label: &str, transcript_hash: &[u8]) -> Secret {
    secret32(&hkdf_expand_label(secret, label, transcript_hash, 32))
}

/// The AES-256-GCM key and IV of a traffic secret.
pub(crate) struct TrafficKeys {
    pub(crate) key: Secret,
    pub(crate) iv: Zeroizing<[u8; 12]>,
}

pub(crate) fn traffic_keys(secret: &[u8]) -> TrafficKeys {
    let mut iv = Zeroizing::new([0u8; 12]);
    iv.copy_from_slice(&hkdf_expand_label(secret, "iv", &[], 12));
    TrafficKeys {
        key: secret32(&hkdf_expand_label(secret, "key", &[], 32)),
        iv,
    }
}

pub(crate) fn finished_key(secret: &[u8]) -> Secret {
    secret32(&hkdf_expand_label(secret, "finished", &[], 32))
}

/// HMAC-SHA256(Finished-Key(secret), transcript_hash).
pub(crate) fn finished_mac(secret: &[u8], transcript_hash: &[u8]) -> Secret {
    let key = finished_key(secret);
    let mut mac =
        <Hmac<Sha256> as Mac>::new_from_slice(key.as_slice()).expect("HMAC takes any key length");
    mac.update(transcript_hash);
    let mut tag = mac.finalize().into_bytes();
    let out = secret32(&tag);
    tag.as_mut_slice().zeroize();
    out
}

// ── Transcript (§ 6.1) ──

/// The running transcript of one handshake:
/// TH(k) = SHA-256("dcp-a2a-r2 transcript" ∥ 0x00 ∥ Σ_{j≤k} u32be(len(e_j)) ∥ e_j).
#[derive(Clone)]
pub(crate) struct Transcript {
    hasher: Sha256,
    hashes: Vec<[u8; 32]>,
}

impl Transcript {
    pub(crate) fn new() -> Self {
        let mut hasher = Sha256::new();
        hasher.update(TRANSCRIPT_LABEL);
        hasher.update([0u8]);
        Transcript {
            hasher,
            hashes: Vec::new(),
        }
    }

    /// Appends an entry and returns TH(k), k being the new number of entries.
    pub(crate) fn add(&mut self, entry: &[u8]) -> [u8; 32] {
        let len = u32::try_from(entry.len()).expect("a transcript entry is at most 2^20 bytes");
        self.hasher.update(len.to_be_bytes());
        self.hasher.update(entry);
        let th: [u8; 32] = self.hasher.clone().finalize().into();
        self.hashes.push(th);
        th
    }

    /// TH(0), the hash of no entry.
    #[cfg(test)]
    pub(crate) fn empty_hash() -> [u8; 32] {
        Self::new().hasher.finalize().into()
    }

    /// TH(1), TH(2), ... so far.
    #[cfg(test)]
    pub(crate) fn hashes(&self) -> &[[u8; 32]] {
        &self.hashes
    }
}

// ── X-Wing (§ 5.2): draft-connolly-cfrg-xwing-kem-11, with the DCP checks ──

/// An X-Wing input refused before or during a KEM operation.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum KemError {
    WrongSize,
    /// The ML-KEM encapsulation key fails the FIPS 203 § 7.2 modulus check.
    EncapsulationKeyCheck,
    /// The X25519 output is all zeros (a low-order `pk_X` or `ct_X`).
    X25519Zero,
}

impl KemError {
    pub(crate) fn as_str(&self) -> &'static str {
        match self {
            Self::WrongSize => "wrong_size",
            Self::EncapsulationKeyCheck => "encapsulation_key_check",
            Self::X25519Zero => "x25519_zero",
        }
    }
}

const ML_KEM_Q: u16 = 3329;
/// 384·k bytes of the ML-KEM-768 encapsulation key hold the 12-bit coefficients of t̂; the last 32 are rho.
const ML_KEM_768_T_BYTES: usize = 1152;

/// FIPS 203 § 7.2 modulus check on pk_M: every 12-bit coefficient of its first 1152 bytes is below q = 3329.
/// Done here explicitly (contract § 12.9), besides the check `fips203` runs when it parses the key.
pub(crate) fn ml_kem_encapsulation_key_valid(pk_m: &[u8]) -> bool {
    if pk_m.len() != ML_KEM_EK_BYTES {
        return false;
    }
    pk_m[..ML_KEM_768_T_BYTES].chunks_exact(3).all(|c| {
        let c0 = u16::from(c[0]) | (u16::from(c[1] & 0x0f) << 8);
        let c1 = (u16::from(c[1]) >> 4) | (u16::from(c[2]) << 4);
        c0 < ML_KEM_Q && c1 < ML_KEM_Q
    })
}

/// X25519(k, u) (RFC 7748 § 5: the scalar clamped, the high bit of u masked); refuses an all-zero output.
fn x25519(scalar: &[u8; 32], u: &[u8; 32]) -> Result<Zeroizing<[u8; 32]>, KemError> {
    let out = Zeroizing::new(MontgomeryPoint(*u).mul_clamped(*scalar).to_bytes());
    if bool::from(out.ct_eq(&[0u8; 32])) {
        return Err(KemError::X25519Zero);
    }
    Ok(out)
}

fn x25519_base(scalar: &[u8; 32]) -> [u8; 32] {
    MontgomeryPoint::mul_base_clamped(*scalar).to_bytes()
}

/// The parts of an X-Wing private key (its 32-byte seed): SHAKE256(seed, 96) = d ∥ z ∥ sk_X.
struct XWingPrivate {
    dk_m: ml_kem_768::DecapsKey,
    ek_m: [u8; ML_KEM_EK_BYTES],
    sk_x: Zeroizing<[u8; 32]>,
    pk_x: [u8; 32],
}

/// SHAKE256(seed, 96).
pub(crate) fn xwing_expand(seed: &[u8]) -> Zeroizing<[u8; 96]> {
    use sha3::digest::{ExtendableOutput, Update, XofReader};
    let mut shake = sha3::Shake256::default();
    shake.update(seed);
    let mut out = Zeroizing::new([0u8; 96]);
    shake.finalize_xof().read(out.as_mut_slice());
    out
}

fn xwing_private(seed: &[u8]) -> Result<XWingPrivate, KemError> {
    if seed.len() != XWING_SEED_BYTES {
        return Err(KemError::WrongSize);
    }
    let expanded = xwing_expand(seed);
    let mut d = Zeroizing::new([0u8; 32]);
    let mut z = Zeroizing::new([0u8; 32]);
    let mut sk_x = Zeroizing::new([0u8; 32]);
    d.copy_from_slice(&expanded[0..32]);
    z.copy_from_slice(&expanded[32..64]);
    sk_x.copy_from_slice(&expanded[64..96]);
    let (ek_m, dk_m) = ml_kem_768::KG::keygen_from_seed(*d, *z);
    let pk_x = x25519_base(&sk_x);
    Ok(XWingPrivate {
        dk_m,
        ek_m: ek_m.into_bytes(),
        sk_x,
        pk_x,
    })
}

/// The X-Wing public key `pk_M ∥ pk_X` (1216 bytes) of a 32-byte seed (the seed is the private key).
pub(crate) fn xwing_public_key(seed: &[u8]) -> Result<Vec<u8>, KemError> {
    let private = xwing_private(seed)?;
    Ok([private.ek_m.as_slice(), private.pk_x.as_slice()].concat())
}

/// The FIPS 203 decapsulation key (2400 bytes) of an X-Wing seed, for the vectors.
#[cfg(test)]
pub(crate) fn xwing_ml_kem_decapsulation_key(seed: &[u8]) -> Vec<u8> {
    xwing_private(seed)
        .expect("a 32-byte seed")
        .dk_m
        .into_bytes()
        .to_vec()
}

/// The X-Wing combiner: SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ "\.//^\").
pub(crate) fn xwing_combiner(ss_m: &[u8], ss_x: &[u8], ct_x: &[u8], pk_x: &[u8]) -> Secret {
    use sha3::Digest as _;
    let mut h = sha3::Sha3_256::new();
    for part in [ss_m, ss_x, ct_x, pk_x, &XWING_LABEL] {
        h.update(part);
    }
    let mut digest = h.finalize();
    let out = secret32(&digest);
    digest.as_mut_slice().zeroize();
    out
}

/// Encapsulation to `public_key` with 64 bytes of randomness (`m` for ML-KEM, then `ek_X` for X25519): the
/// ciphertext `ct_M ∥ ct_X` (1120 bytes) and the shared secret. Runs the FIPS 203 § 7.2 check on pk_M and
/// refuses an all-zero X25519 output. The randomness is only read.
pub(crate) fn xwing_encapsulate(
    public_key: &[u8],
    eseed: &[u8],
) -> Result<(Vec<u8>, Secret), KemError> {
    if public_key.len() != XWING_PUBLIC_KEY_BYTES || eseed.len() != XWING_ENCAPSULATION_SEED_BYTES {
        return Err(KemError::WrongSize);
    }
    let (pk_m, pk_x) = public_key.split_at(ML_KEM_EK_BYTES);
    if !ml_kem_encapsulation_key_valid(pk_m) {
        return Err(KemError::EncapsulationKeyCheck);
    }
    let ek_m =
        ml_kem_768::EncapsKey::try_from_bytes(pk_m.try_into().map_err(|_| KemError::WrongSize)?)
            .map_err(|_| KemError::EncapsulationKeyCheck)?;
    let mut m = Zeroizing::new([0u8; 32]);
    let mut ek_x = Zeroizing::new([0u8; 32]);
    m.copy_from_slice(&eseed[..32]);
    ek_x.copy_from_slice(&eseed[32..]);
    let pk_x: [u8; 32] = pk_x.try_into().map_err(|_| KemError::WrongSize)?;

    let ct_x = x25519_base(&ek_x);
    let ss_x = x25519(&ek_x, &pk_x)?;
    let (ss_m, ct_m) = ek_m.encaps_from_seed(&m);
    let ss_m = Zeroizing::new(ss_m.into_bytes());
    let ss = xwing_combiner(ss_m.as_slice(), ss_x.as_slice(), &ct_x, &pk_x);
    Ok(([ct_m.into_bytes().as_slice(), ct_x.as_slice()].concat(), ss))
}

/// Decapsulation of `ciphertext` with the 32-byte seed. Refuses an all-zero X25519 output.
pub(crate) fn xwing_decapsulate(ciphertext: &[u8], seed: &[u8]) -> Result<Secret, KemError> {
    if ciphertext.len() != XWING_CIPHERTEXT_BYTES || seed.len() != XWING_SEED_BYTES {
        return Err(KemError::WrongSize);
    }
    let private = xwing_private(seed)?;
    let (ct_m, ct_x) = ciphertext.split_at(ML_KEM_CT_BYTES);
    let ct_x: [u8; 32] = ct_x.try_into().map_err(|_| KemError::WrongSize)?;
    let ss_x = x25519(&private.sk_x, &ct_x)?;
    let ct_m =
        ml_kem_768::CipherText::try_from_bytes(ct_m.try_into().map_err(|_| KemError::WrongSize)?)
            .map_err(|_| KemError::WrongSize)?;
    let ss_m = private
        .dk_m
        .try_decaps(&ct_m)
        .map_err(|_| KemError::WrongSize)?;
    let ss_m = Zeroizing::new(ss_m.into_bytes());
    Ok(xwing_combiner(
        ss_m.as_slice(),
        ss_x.as_slice(),
        &ct_x,
        &private.pk_x,
    ))
}

// ── AES-256-GCM ──

/// ct ∥ tag (16 bytes).
pub(crate) fn aead_seal(key: &[u8; 32], nonce: &[u8; 12], aad: &[u8], plaintext: &[u8]) -> Vec<u8> {
    let cipher = Aes256Gcm::new(key.into());
    cipher
        .encrypt(
            Nonce::from_slice(nonce),
            Payload {
                msg: plaintext,
                aad,
            },
        )
        .expect("AES-GCM seals any plaintext of at most 2^20 bytes")
}

/// The plaintext, or None when the tag does not verify.
pub(crate) fn aead_open(
    key: &[u8; 32],
    nonce: &[u8; 12],
    aad: &[u8],
    sealed: &[u8],
) -> Option<Zeroizing<Vec<u8>>> {
    if sealed.len() < 16 {
        return None;
    }
    let cipher = Aes256Gcm::new(key.into());
    cipher
        .decrypt(Nonce::from_slice(nonce), Payload { msg: sealed, aad })
        .ok()
        .map(Zeroizing::new)
}

// ── Key schedule (§ 6.3, § 10) ──

/// HS = HKDF-Extract(0^32, ss), hs_i2r and hs_r2i (Derive-Secret over TH(2)).
pub(crate) struct HandshakeSecrets {
    pub(crate) handshake: Secret,
    pub(crate) i2r: Secret,
    pub(crate) r2i: Secret,
}

pub(crate) fn handshake_secrets(shared_secret: &[u8], th2: &[u8]) -> HandshakeSecrets {
    // The all-zero salt is fixed by the proposal (§ 6.3), as in RFC 5869 § 2.2 when no salt is given:
    // the secret input is the X-Wing shared secret, never this constant.
    let handshake = hkdf_extract(&[0u8; 32], shared_secret);
    let i2r = derive_secret(handshake.as_slice(), "i hs traffic", th2);
    let r2i = derive_secret(handshake.as_slice(), "r hs traffic", th2);
    HandshakeSecrets {
        handshake,
        i2r,
        r2i,
    }
}

/// SHA-256 of the empty string.
fn empty_hash() -> [u8; 32] {
    sha256(&[])
}

/// The salt Derive-Secret(secret, "derived", H("")) and HKDF-Extract(salt, ikm).
pub(crate) fn next_extract(secret: &[u8], ikm: &[u8]) -> (Secret, Secret) {
    let salt = derive_secret(secret, "derived", &empty_hash());
    let next = hkdf_extract(salt.as_slice(), ikm);
    (salt, next)
}

/// MS = HKDF-Extract(Derive-Secret(HS, "derived", H("")), 0^32).
pub(crate) fn master_secret(handshake: &[u8]) -> Secret {
    next_extract(handshake, &[0u8; 32]).1
}

/// (ap_i2r, ap_r2i) = Derive-Secret(MS, "i ap traffic" | "r ap traffic", TH).
pub(crate) fn application_secrets(master: &[u8], th: &[u8]) -> (Secret, Secret) {
    (
        derive_secret(master, "i ap traffic", th),
        derive_secret(master, "r ap traffic", th),
    )
}

/// sid = Derive-Secret(MS, "session id", TH(9)) (session_id is its hex).
pub(crate) fn session_id_bytes(master: &[u8], th9: &[u8]) -> [u8; 32] {
    *derive_secret(master, "session id", th9)
}

/// TH_rk = SHA-256("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey)
///         ∥ u32be(len(C(rekey_response))) ∥ C(rekey_response)).
pub(crate) fn rekey_transcript_hash(
    sid: &[u8],
    next_epoch: u32,
    rekey: &[u8],
    response: &[u8],
) -> [u8; 32] {
    let len = |b: &[u8]| {
        u32::try_from(b.len())
            .expect("a record plaintext is at most 2^20 bytes")
            .to_be_bytes()
    };
    sha256(&[
        REKEY_LABEL,
        &[0u8],
        sid,
        &next_epoch.to_be_bytes(),
        &len(rekey),
        rekey,
        &len(response),
        response,
    ])
}

/// MS[n+1] = HKDF-Extract(Derive-Secret(MS[n], "derived", H("")), ss) and the application secrets of epoch
/// n+1 over TH_rk: (MS[n+1], ap_i2r, ap_r2i).
pub(crate) fn rekey_secrets(
    master: &[u8],
    shared_secret: &[u8],
    th_rk: &[u8],
) -> (Secret, Secret, Secret) {
    let next = next_extract(master, shared_secret).1;
    let (i2r, r2i) = application_secrets(next.as_slice(), th_rk);
    (next, i2r, r2i)
}

// ── Records (§ 9.1, § 9.2) ──

/// The direction of a record: 0x01 initiator to responder, 0x02 responder to initiator.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Direction {
    I2r = 0x01,
    R2i = 0x02,
}

/// iv XOR (0^32 ∥ u64be(seq)).
pub(crate) fn record_nonce(iv: &[u8; 12], seq: u64) -> [u8; 12] {
    let mut nonce = *iv;
    for (n, s) in nonce[4..].iter_mut().zip(seq.to_be_bytes()) {
        *n ^= s;
    }
    nonce
}

/// "dcp-a2a-r2 record" ∥ 0x00 ∥ sid ∥ u8(direction) ∥ u32be(epoch) ∥ u64be(seq).
pub(crate) fn record_aad(sid: &[u8; 32], direction: Direction, epoch: u32, seq: u64) -> Vec<u8> {
    let mut aad = Vec::with_capacity(RECORD_LABEL.len() + 1 + 32 + 1 + 4 + 8);
    aad.extend_from_slice(RECORD_LABEL);
    aad.push(0);
    aad.extend_from_slice(sid);
    aad.push(direction as u8);
    aad.extend_from_slice(&epoch.to_be_bytes());
    aad.extend_from_slice(&seq.to_be_bytes());
    aad
}

/// The A2A_RECORD of one plaintext: `C({type, session_id, epoch, seq, ciphertext_b64})`.
pub(crate) fn seal_record(
    keys: &TrafficKeys,
    sid: &[u8; 32],
    direction: Direction,
    epoch: u32,
    seq: u64,
    plaintext: &[u8],
) -> Vec<u8> {
    let aad = record_aad(sid, direction, epoch, seq);
    let sealed = aead_seal(&keys.key, &record_nonce(&keys.iv, seq), &aad, plaintext);
    let record = serde_json::json!({
        "type": "A2A_RECORD",
        "session_id": hex::encode(sid),
        "epoch": epoch,
        "seq": seq,
        "ciphertext_b64": b64(&sealed),
    });
    canonical_bytes(&record).expect("a record holds strings and integers only")
}
