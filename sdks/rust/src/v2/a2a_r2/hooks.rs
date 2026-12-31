//! Randomness and the test hooks of the handshake (contract § 13.4: never public). Outside `cfg(test)` the
//! random source is always the system CSPRNG and every hook is absent; the unit tests and the vectors replay
//! set them through `cfg(test)` functions only.

use rand::rngs::OsRng;
use rand::RngCore;
use zeroize::Zeroizing;

use super::R2Error;
use crate::providers::ml_dsa_65::MlDsa65Provider;
use crate::v2::crypto_provider::CryptoProvider;

#[cfg(test)]
use std::collections::VecDeque;
#[cfg(test)]
use std::sync::{Arc, Mutex};

/// Where a party's random bytes come from: the system CSPRNG, or (tests only) recorded bytes in order.
#[derive(Clone, Default)]
pub(crate) struct Randomness {
    #[cfg(test)]
    replay: Option<Arc<Mutex<VecDeque<Vec<u8>>>>>,
}

impl Randomness {
    /// `length` random bytes, erased when dropped.
    pub(crate) fn bytes(&self, length: usize) -> Result<Zeroizing<Vec<u8>>, R2Error> {
        #[cfg(test)]
        if let Some(queue) = &self.replay {
            let next = queue.lock().expect("test randomness").pop_front();
            return match next {
                Some(bytes) if bytes.len() == length => Ok(Zeroizing::new(bytes)),
                Some(bytes) => Err(R2Error::Internal(format!(
                    "test randomness: {} recorded bytes where {} are asked for",
                    bytes.len(),
                    length
                ))),
                None => Err(R2Error::Internal(
                    "test randomness: no more recorded bytes".into(),
                )),
            };
        }
        let mut out = Zeroizing::new(vec![0u8; length]);
        OsRng
            .try_fill_bytes(&mut out)
            .map_err(|e| R2Error::Internal(format!("the system random source failed: {e}")))?;
        Ok(out)
    }

    /// Tests only: serves `chunks` in order, then fails.
    #[cfg(test)]
    pub(crate) fn replay(chunks: Vec<Vec<u8>>) -> Self {
        Randomness {
            replay: Some(Arc::new(Mutex::new(chunks.into()))),
        }
    }
}

/// Tests only: the intermediate values a party reports, by name, in order.
#[cfg(test)]
pub(crate) type Trace = Arc<Mutex<Vec<(String, Vec<u8>)>>>;

/// Lets the tests and the vectors replay make faulty or reproducible messages. Empty outside `cfg(test)`.
#[derive(Clone, Default)]
pub(crate) struct Hooks {
    /// The role written in the signed payload.
    #[cfg(test)]
    pub(crate) role: Option<String>,
    /// Sign the transcript with a classical-only composite signature.
    #[cfg(test)]
    pub(crate) classical_only_auth: bool,
    /// Sign ML-DSA-65 without the random input (FIPS 204 deterministic variant), as the vectors do.
    #[cfg(test)]
    pub(crate) deterministic_pq: bool,
    /// Receives every intermediate value: TH1..TH9, ss, HS, hs_i2r, hs_r2i, MS, ap_i2r, ap_r2i, sid,
    /// finished_R, finished_I.
    #[cfg(test)]
    pub(crate) trace: Option<Trace>,
}

impl Hooks {
    pub(crate) fn role<'a>(&'a self, role: &'a str) -> &'a str {
        #[cfg(test)]
        if let Some(r) = &self.role {
            return r;
        }
        role
    }

    pub(crate) fn classical_only_auth(&self) -> bool {
        #[cfg(test)]
        if self.classical_only_auth {
            return true;
        }
        false
    }

    /// The ML-DSA-65 signer of the handshake.
    pub(crate) fn pq_signer(&self) -> Box<dyn CryptoProvider> {
        #[cfg(test)]
        if self.deterministic_pq {
            return Box::new(DeterministicMlDsa65);
        }
        Box::new(MlDsa65Provider)
    }

    #[allow(unused_variables)]
    pub(crate) fn trace(&self, name: &str, value: &[u8]) {
        #[cfg(test)]
        if let Some(trace) = &self.trace {
            trace
                .lock()
                .expect("trace")
                .push((name.to_string(), value.to_vec()));
        }
    }
}

/// ML-DSA-65 that signs with the random input set to 32 zero bytes (FIPS 204, deterministic variant), so a
/// test run reproduces the signatures of the vectors.
#[cfg(test)]
pub(crate) struct DeterministicMlDsa65;

#[cfg(test)]
impl CryptoProvider for DeterministicMlDsa65 {
    fn alg(&self) -> &str {
        "ml-dsa-65"
    }
    fn key_size(&self) -> usize {
        MlDsa65Provider.key_size()
    }
    fn sig_size(&self) -> usize {
        MlDsa65Provider.sig_size()
    }
    fn is_constant_time(&self) -> bool {
        true
    }
    fn generate_keypair(
        &self,
    ) -> Result<crate::v2::crypto_provider::GeneratedKeypair, crate::v2::crypto_provider::CryptoError>
    {
        MlDsa65Provider.generate_keypair()
    }
    fn sign(
        &self,
        message: &[u8],
        secret_key_b64: &str,
    ) -> Result<Vec<u8>, crate::v2::crypto_provider::CryptoError> {
        use base64::Engine;
        use fips204::ml_dsa_65;
        use fips204::traits::{SerDes, Signer};
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(secret_key_b64)
            .map_err(|e| crate::v2::crypto_provider::CryptoError::KeyError(e.to_string()))?;
        let array: [u8; 4032] = bytes.as_slice().try_into().map_err(|_| {
            crate::v2::crypto_provider::CryptoError::KeyError("ML-DSA-65 secret key length".into())
        })?;
        let key = ml_dsa_65::PrivateKey::try_from_bytes(array)
            .map_err(|e| crate::v2::crypto_provider::CryptoError::KeyError(e.to_string()))?;
        key.try_sign_with_seed(&[0u8; 32], message, &[])
            .map(|sig| sig.to_vec())
            .map_err(|e| crate::v2::crypto_provider::CryptoError::SignatureError(e.to_string()))
    }
    fn verify(
        &self,
        message: &[u8],
        signature: &[u8],
        public_key_b64: &str,
    ) -> Result<bool, crate::v2::crypto_provider::CryptoError> {
        MlDsa65Provider.verify(message, signature, public_key_b64)
    }
}
