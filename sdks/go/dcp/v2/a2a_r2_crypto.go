package v2

// Primitives of dcp-a2a/r2 (DCP-04 handshake revision 2, docs/proposals/a2a-handshake-r2 §§ 5–6, 9–10): X-Wing
// composed from the standard library exactly as draft-connolly-cfrg-xwing-kem-11, the labelled HKDF and key
// schedule, the running transcript hash and the record protection. Only the standard library is used:
// crypto/mlkem (key generation from the 64-byte seed d ∥ z, the FIPS 203 § 7.2 encapsulation-key check), its
// crypto/mlkem/mlkemtest derandomized encapsulation (only when the caller injects the randomness, for vectors),
// crypto/ecdh X25519 (which refuses an all-zero output), crypto/sha3, crypto/hkdf, crypto/hmac and AES-256-GCM.

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/mlkem"
	"crypto/mlkem/mlkemtest"
	"crypto/rand"
	"crypto/sha256"
	"crypto/sha3"
	"encoding/binary"
	"errors"
	"fmt"
	"hash"
)

// X-Wing sizes (draft-connolly-cfrg-xwing-kem-11 § 5.1).
const (
	XWingSeedSize          = 32
	XWingEncapsSeedSize    = 64
	XWingPublicKeySize     = 1216
	XWingCiphertextSize    = 1120
	XWingSharedSecretSize  = 32
	xwingMLKEMPublicSize   = mlkem.EncapsulationKeySize768 // 1184
	xwingMLKEMCiphertext   = mlkem.CiphertextSize768       // 1088
	xwingExpandedSecretLen = 96
)

// xwingLabel is the X-Wing combiner label, the ASCII of `\.//^\`.
var xwingLabel = []byte{0x5c, 0x2e, 0x2f, 0x2f, 0x5e, 0x5c}

// X-Wing refusals: errXWingAllZero is the DCP addition to X-Wing (an X25519 output of all zeros, from a low-order
// pk_X or ct_X, aborts); errXWingKeyCheck is the FIPS 203 § 7.2 encapsulation-key check; errXWingSize a key,
// ciphertext or seed of the wrong size.
var (
	errXWingAllZero  = errors.New("x-wing: the X25519 output is all zero (low-order point)")
	errXWingKeyCheck = errors.New("x-wing: the ML-KEM encapsulation key fails the FIPS 203 check")
	errXWingSize     = errors.New("x-wing: wrong size")
)

// xwingKey is an X-Wing decapsulation key expanded from its 32-byte seed.
type xwingKey struct {
	seed []byte
	dk   *mlkem.DecapsulationKey768
	skX  *ecdh.PrivateKey
	pkX  []byte
	pk   []byte
}

// xwingKeyFromSeed is X-Wing key generation from a seed: SHAKE256(seed, 96) = d ∥ z ∥ sk_X, the ML-KEM-768 key
// from d ∥ z, pk_X = X25519(sk_X, 9) and pk = pk_M ∥ pk_X.
func xwingKeyFromSeed(seed []byte) (*xwingKey, error) {
	if len(seed) != XWingSeedSize {
		return nil, fmt.Errorf("%w: the seed must be %d bytes", errXWingSize, XWingSeedSize)
	}
	expanded := sha3.SumSHAKE256(seed, xwingExpandedSecretLen)
	defer clear(expanded)
	dk, err := mlkem.NewDecapsulationKey768(expanded[:64])
	if err != nil {
		return nil, fmt.Errorf("x-wing: %w", err)
	}
	skX, err := ecdh.X25519().NewPrivateKey(expanded[64:96])
	if err != nil {
		return nil, fmt.Errorf("x-wing: %w", err)
	}
	pkX := skX.PublicKey().Bytes()
	pk := make([]byte, 0, XWingPublicKeySize)
	pk = append(pk, dk.EncapsulationKey().Bytes()...)
	pk = append(pk, pkX...)
	return &xwingKey{seed: append([]byte{}, seed...), dk: dk, skX: skX, pkX: pkX, pk: pk}, nil
}

// erase clears the seed it holds; the expanded ML-KEM and X25519 keys are opaque standard library values that
// the garbage collector reclaims (best effort).
func (k *xwingKey) erase() {
	if k == nil {
		return
	}
	clear(k.seed)
	k.dk, k.skX = nil, nil
}

// xwingCombiner is SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ label).
func xwingCombiner(ssM, ssX, ctX, pkX []byte) []byte {
	h := sha3.New256()
	h.Write(ssM)
	h.Write(ssX)
	h.Write(ctX)
	h.Write(pkX)
	h.Write(xwingLabel)
	return h.Sum(nil)
}

// x25519 is X25519(scalar, point) through crypto/ecdh, which refuses an all-zero output.
func x25519(scalar *ecdh.PrivateKey, point []byte) ([]byte, error) {
	peer, err := ecdh.X25519().NewPublicKey(point)
	if err != nil {
		return nil, fmt.Errorf("x-wing: %w", err)
	}
	out, err := scalar.ECDH(peer)
	if err != nil {
		return nil, errXWingAllZero
	}
	return out, nil
}

// xwingEncapsulate encapsulates to pk. eseed nil draws fresh randomness (crypto/mlkem and crypto/rand); a 64-byte
// eseed is the draft's derandomized encapsulation: its first 32 bytes are the ML-KEM message m, its last 32 the
// X25519 ephemeral scalar. pk_M first passes the FIPS 203 § 7.2 encapsulation-key check (length and modulus).
func xwingEncapsulate(pk, eseed []byte) (ss, ct []byte, err error) {
	if len(pk) != XWingPublicKeySize {
		return nil, nil, fmt.Errorf("%w: the public key must be %d bytes", errXWingSize, XWingPublicKeySize)
	}
	if eseed != nil && len(eseed) != XWingEncapsSeedSize {
		return nil, nil, fmt.Errorf("%w: the encapsulation seed must be %d bytes", errXWingSize, XWingEncapsSeedSize)
	}
	ek, err := mlkem.NewEncapsulationKey768(pk[:xwingMLKEMPublicSize])
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %v", errXWingKeyCheck, err)
	}
	pkX := pk[xwingMLKEMPublicSize:]
	var ssM, ctM []byte
	var ekX *ecdh.PrivateKey
	if eseed == nil {
		ssM, ctM = ek.Encapsulate()
		if ekX, err = ecdh.X25519().GenerateKey(rand.Reader); err != nil {
			return nil, nil, fmt.Errorf("x-wing: %w", err)
		}
	} else {
		if ssM, ctM, err = mlkemtest.Encapsulate768(ek, eseed[:32]); err != nil {
			return nil, nil, fmt.Errorf("x-wing: %w", err)
		}
		if ekX, err = ecdh.X25519().NewPrivateKey(eseed[32:]); err != nil {
			return nil, nil, fmt.Errorf("x-wing: %w", err)
		}
	}
	defer clear(ssM)
	ctX := ekX.PublicKey().Bytes()
	ssX, err := x25519(ekX, pkX)
	if err != nil {
		return nil, nil, err
	}
	defer clear(ssX)
	ct = make([]byte, 0, XWingCiphertextSize)
	ct = append(ct, ctM...)
	ct = append(ct, ctX...)
	return xwingCombiner(ssM, ssX, ctX, pkX), ct, nil
}

// xwingDecapsulate decapsulates ct with k.
func xwingDecapsulate(k *xwingKey, ct []byte) ([]byte, error) {
	if len(ct) != XWingCiphertextSize {
		return nil, fmt.Errorf("%w: the ciphertext must be %d bytes", errXWingSize, XWingCiphertextSize)
	}
	if k == nil || k.dk == nil || k.skX == nil {
		return nil, errors.New("x-wing: the decapsulation key was erased")
	}
	ssM, err := k.dk.Decapsulate(ct[:xwingMLKEMCiphertext])
	if err != nil {
		return nil, fmt.Errorf("x-wing: %w", err)
	}
	defer clear(ssM)
	ctX := ct[xwingMLKEMCiphertext:]
	ssX, err := x25519(k.skX, ctX)
	if err != nil {
		return nil, err
	}
	defer clear(ssX)
	return xwingCombiner(ssM, ssX, ctX, k.pkX), nil
}

// ── Labelled HKDF and key schedule (§ 6.2, § 6.3) ──

const (
	a2aR2LabelPrefix      = "dcp-a2a-r2 "
	a2aR2TranscriptLabel  = "dcp-a2a-r2 transcript"
	a2aR2RecordLabel      = "dcp-a2a-r2 record"
	a2aR2RekeyLabel       = "dcp-a2a-r2 rekey"
	a2aR2SecretSize       = 32
	a2aR2KeySize          = 32
	a2aR2IVSize           = 12
	a2aR2TagSize          = 16
	a2aR2DirectionI2R     = 0x01
	a2aR2DirectionR2I     = 0x02
	a2aR2MaxRecordSeq     = 1 << 24
	a2aR2MaxRecordPayload = 1 << 20
	a2aR2MaxBytesPerKey   = 1 << 34
)

func newSHA256() hash.Hash { return sha256.New() }

// hkdfExtract is HKDF-Extract(salt, IKM) with SHA-256.
func hkdfExtract(salt, ikm []byte) []byte {
	prk, err := hkdf.Extract(newSHA256, ikm, salt)
	if err != nil {
		panic("a2a r2: hkdf extract: " + err.Error()) // only for a FIPS-only mode that refuses short keys
	}
	return prk
}

// hkdfExpandLabel is HKDF-Expand-Label(S, L, Ctx, N) = HKDF-Expand(S, u16be(N) ∥ u8(len(P ∥ L)) ∥ P ∥ L ∥
// u8(len(Ctx)) ∥ Ctx, N) with P = "dcp-a2a-r2 ".
func hkdfExpandLabel(secret []byte, label string, context []byte, length int) []byte {
	full := a2aR2LabelPrefix + label
	if length < 0 || length > 0xffff || len(full) > 255 || len(context) > 255 {
		panic("a2a r2: HKDF-Expand-Label input out of range")
	}
	info := make([]byte, 0, 2+1+len(full)+1+len(context))
	info = binary.BigEndian.AppendUint16(info, uint16(length))
	info = append(info, byte(len(full)))
	info = append(info, full...)
	info = append(info, byte(len(context)))
	info = append(info, context...)
	out, err := hkdf.Expand(newSHA256, secret, string(info), length)
	if err != nil {
		panic("a2a r2: hkdf expand: " + err.Error())
	}
	return out
}

// deriveSecret is Derive-Secret(S, L, TH) = HKDF-Expand-Label(S, L, TH, 32).
func deriveSecret(secret []byte, label string, th []byte) []byte {
	return hkdfExpandLabel(secret, label, th, a2aR2SecretSize)
}

// trafficKeys is Traffic(S): key = HKDF-Expand-Label(S, "key", "", 32), iv = HKDF-Expand-Label(S, "iv", "", 12).
func trafficKeys(secret []byte) (key, iv []byte) {
	return hkdfExpandLabel(secret, "key", nil, a2aR2KeySize), hkdfExpandLabel(secret, "iv", nil, a2aR2IVSize)
}

// finishedKey is Finished-Key(S) = HKDF-Expand-Label(S, "finished", "", 32).
func finishedKey(secret []byte) []byte {
	return hkdfExpandLabel(secret, "finished", nil, a2aR2SecretSize)
}

// finishedMAC is HMAC-SHA256(Finished-Key(S), TH).
func finishedMAC(secret, th []byte) []byte {
	fk := finishedKey(secret)
	defer clear(fk)
	m := hmac.New(newSHA256, fk)
	m.Write(th)
	return m.Sum(nil)
}

// emptyHash is SHA-256("").
var emptyHash = sha256.Sum256(nil)

// a2aR2Schedule holds the secrets of § 6.3.
type a2aR2Schedule struct {
	hs, hsI2R, hsR2I []byte
	ms               []byte
	apI2R, apR2I     []byte
	sid              []byte
}

// handshakeSecrets derives HS, hs_i2r and hs_r2i from ss and TH(2).
func handshakeSecrets(ss, th2 []byte) *a2aR2Schedule {
	hs := hkdfExtract(make([]byte, a2aR2SecretSize), ss)
	return &a2aR2Schedule{
		hs:    hs,
		hsI2R: deriveSecret(hs, "i hs traffic", th2),
		hsR2I: deriveSecret(hs, "r hs traffic", th2),
	}
}

// masterSecret is MS = HKDF-Extract(salt = Derive-Secret(prev, "derived", SHA-256("")), IKM), used for MS (prev =
// HS, IKM = 0^32) and for MS[n+1] (prev = MS[n], IKM = ss_new).
func masterSecret(prev, ikm []byte) []byte {
	salt := deriveSecret(prev, "derived", emptyHash[:])
	defer clear(salt)
	return hkdfExtract(salt, ikm)
}

// applicationSecrets derives MS, the epoch-0 application secrets and sid from TH(9).
func (s *a2aR2Schedule) applicationSecrets(th9 []byte) {
	s.ms = masterSecret(s.hs, make([]byte, a2aR2SecretSize))
	s.apI2R = deriveSecret(s.ms, "i ap traffic", th9)
	s.apR2I = deriveSecret(s.ms, "r ap traffic", th9)
	s.sid = deriveSecret(s.ms, "session id", th9)
}

// eraseHandshake clears ss-derived handshake secrets once CONFIRM is processed (§ 6.3).
func (s *a2aR2Schedule) eraseHandshake() {
	clear(s.hs)
	clear(s.hsI2R)
	clear(s.hsR2I)
}

// rekeyTranscript is TH_rk = H("dcp-a2a-r2 rekey" ∥ 0x00 ∥ sid ∥ u32be(n+1) ∥ u32be(len(C(rekey))) ∥ C(rekey) ∥
// u32be(len(C(rekey_response))) ∥ C(rekey_response)) (§ 10).
func rekeyTranscript(sid []byte, nextEpoch uint32, rekeyPlaintext, responsePlaintext []byte) []byte {
	h := sha256.New()
	h.Write([]byte(a2aR2RekeyLabel))
	h.Write([]byte{0})
	h.Write(sid)
	h.Write(binary.BigEndian.AppendUint32(nil, nextEpoch))
	h.Write(binary.BigEndian.AppendUint32(nil, uint32(len(rekeyPlaintext))))
	h.Write(rekeyPlaintext)
	h.Write(binary.BigEndian.AppendUint32(nil, uint32(len(responsePlaintext))))
	h.Write(responsePlaintext)
	return h.Sum(nil)
}

// rekeySecrets is MS[n+1] and the application secrets of epoch n+1.
func rekeySecrets(ms, ssNew, thRk []byte) (msNext, apI2R, apR2I []byte) {
	msNext = masterSecret(ms, ssNew)
	return msNext, deriveSecret(msNext, "i ap traffic", thRk), deriveSecret(msNext, "r ap traffic", thRk)
}

// ── Transcript (§ 6.1) ──

// a2aR2Transcript is the running transcript hash: TH(k) = SHA-256("dcp-a2a-r2 transcript" ∥ 0x00 ∥ Σ u32be(len(e))
// ∥ e). It keeps every TH(k) and entry, for the vectors.
type a2aR2Transcript struct {
	h       hash.Hash
	entries [][]byte
	hashes  [][]byte
}

func newA2AR2Transcript() *a2aR2Transcript {
	h := sha256.New()
	h.Write([]byte(a2aR2TranscriptLabel))
	h.Write([]byte{0})
	return &a2aR2Transcript{h: h}
}

// add appends one entry and returns TH(k) for the new k.
func (t *a2aR2Transcript) add(entry []byte) []byte {
	t.h.Write(binary.BigEndian.AppendUint32(nil, uint32(len(entry))))
	t.h.Write(entry)
	t.entries = append(t.entries, append([]byte{}, entry...))
	th := t.h.Sum(nil)
	t.hashes = append(t.hashes, th)
	return th
}

// th returns TH(k), 1-based.
func (t *a2aR2Transcript) th(k int) []byte { return t.hashes[k-1] }

// ── AEAD and records (§ 9.1, § 9.2) ──

func newAESGCM(key []byte) (cipher.AEAD, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	return cipher.NewGCM(block)
}

// recordNonce is iv XOR (0^32 ∥ u64be(seq)).
func recordNonce(iv []byte, seq uint64) []byte {
	nonce := append([]byte{}, iv...)
	var s [8]byte
	binary.BigEndian.PutUint64(s[:], seq)
	for i := 0; i < 8; i++ {
		nonce[4+i] ^= s[i]
	}
	return nonce
}

// recordAAD is "dcp-a2a-r2 record" ∥ 0x00 ∥ sid ∥ u8(direction) ∥ u32be(epoch) ∥ u64be(seq).
func recordAAD(sid []byte, direction byte, epoch uint32, seq uint64) []byte {
	aad := make([]byte, 0, len(a2aR2RecordLabel)+1+len(sid)+1+4+8)
	aad = append(aad, a2aR2RecordLabel...)
	aad = append(aad, 0)
	aad = append(aad, sid...)
	aad = append(aad, direction)
	aad = binary.BigEndian.AppendUint32(aad, epoch)
	aad = binary.BigEndian.AppendUint64(aad, seq)
	return aad
}

// a2aR2Traffic is one (key, iv) of a direction and epoch, with its AEAD.
type a2aR2Traffic struct {
	aead cipher.AEAD
	key  []byte
	iv   []byte
}

func newA2AR2Traffic(secret []byte) (*a2aR2Traffic, error) {
	key, iv := trafficKeys(secret)
	aead, err := newAESGCM(key)
	if err != nil {
		return nil, err
	}
	return &a2aR2Traffic{aead: aead, key: key, iv: iv}, nil
}

func (t *a2aR2Traffic) erase() {
	if t == nil {
		return
	}
	clear(t.key)
	clear(t.iv)
	t.aead = nil
}
