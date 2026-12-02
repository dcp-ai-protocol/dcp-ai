package v2

// Test-only access to the dcp-a2a/r2 internals, for the tests of package v2_test and the shared vectors
// (tests/interop/v2/a2a_r2_vectors.json). Nothing here is reachable from a non-test build.

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"time"
)

func XWingKeyFromSeedForTests(seed []byte) ([]byte, error) {
	k, err := xwingKeyFromSeed(seed)
	if err != nil {
		return nil, err
	}
	return k.pk, nil
}

func XWingEncapsulateForTests(pk, eseed []byte) (ss, ct []byte, err error) {
	return xwingEncapsulate(pk, eseed)
}

func XWingDecapsulateForTests(seed, ct []byte) ([]byte, error) {
	k, err := xwingKeyFromSeed(seed)
	if err != nil {
		return nil, err
	}
	return xwingDecapsulate(k, ct)
}

func XWingCombinerForTests(ssM, ssX, ctX, pkX []byte) []byte {
	return xwingCombiner(ssM, ssX, ctX, pkX)
}

func IsXWingAllZeroForTests(err error) bool { return errors.Is(err, errXWingAllZero) }

func HKDFExtractForTests(salt, ikm []byte) []byte { return hkdfExtract(salt, ikm) }

func HKDFExpandLabelForTests(secret []byte, label string, context []byte, length int) []byte {
	return hkdfExpandLabel(secret, label, context, length)
}

func FinishedMACForTests(secret, th []byte) []byte { return finishedMAC(secret, th) }

// TranscriptHashesForTests returns TH(1..len(entries)).
func TranscriptHashesForTests(entries [][]byte) [][]byte {
	t := newA2AR2Transcript()
	for _, e := range entries {
		t.add(e)
	}
	return t.hashes
}

// A2AR2ScheduleForTests is every value of the key schedule of § 6.3 for a shared secret, TH(2) and TH(9).
type A2AR2ScheduleForTests struct {
	HS, HsI2R, HsR2I                     []byte
	HsI2RKey, HsI2RIV, HsR2IKey, HsR2IIV []byte
	FinishedKeyI2R, FinishedKeyR2I       []byte
	Derived, MS, ApI2R, ApR2I, SID       []byte
	ApI2RKey, ApI2RIV, ApR2IKey, ApR2IIV []byte
}

func ScheduleForTests(ss, th2, th9 []byte) A2AR2ScheduleForTests {
	s := handshakeSecrets(ss, th2)
	out := A2AR2ScheduleForTests{HS: s.hs, HsI2R: s.hsI2R, HsR2I: s.hsR2I}
	out.HsI2RKey, out.HsI2RIV = trafficKeys(s.hsI2R)
	out.HsR2IKey, out.HsR2IIV = trafficKeys(s.hsR2I)
	out.FinishedKeyI2R, out.FinishedKeyR2I = finishedKey(s.hsI2R), finishedKey(s.hsR2I)
	out.Derived = deriveSecret(s.hs, "derived", emptyHash[:])
	s.applicationSecrets(th9)
	out.MS, out.ApI2R, out.ApR2I, out.SID = s.ms, s.apI2R, s.apR2I, s.sid
	out.ApI2RKey, out.ApI2RIV = trafficKeys(s.apI2R)
	out.ApR2IKey, out.ApR2IIV = trafficKeys(s.apR2I)
	return out
}

func RecordNonceForTests(iv []byte, seq uint64) []byte { return recordNonce(iv, seq) }

func RecordAADForTests(sid []byte, direction byte, epoch uint32, seq uint64) []byte {
	return recordAAD(sid, direction, epoch, seq)
}

// SealRecordForTests seals plaintext (used as given, canonical or not) under (key, iv).
func SealRecordForTests(key, iv, sid []byte, direction byte, epoch uint32, seq uint64, plaintext []byte) ([]byte, error) {
	aead, err := newAESGCM(key)
	if err != nil {
		return nil, err
	}
	return sealA2AR2Record(&a2aR2Traffic{aead: aead, key: key, iv: iv}, sid, direction, epoch, seq, plaintext)
}

func RecordPlaintextForTests(contentType string, sentAt string, body map[string]interface{}) ([]byte, error) {
	return a2aR2Encode(map[string]interface{}{"content_type": contentType, "sent_at": sentAt, "body": body}, A2AR2MaxMessageBytes)
}

func TimeForTests(t time.Time) string { return a2aR2Time(t) }

// RekeyForTests is TH_rk and the secrets of epoch n+1 (§ 10).
func RekeyForTests(ms, ssNew, sid []byte, nextEpoch uint32, rekeyPlaintext, responsePlaintext []byte) (thRk, msNext, apI2R, apR2I []byte) {
	thRk = rekeyTranscript(sid, nextEpoch, rekeyPlaintext, responsePlaintext)
	msNext, apI2R, apR2I = rekeySecrets(ms, ssNew, thRk)
	return
}

func IngestForTests(data []byte) (interface{}, []byte, error) {
	return a2aR2Ingest(data, A2AR2MaxRecordBytes)
}

// SessionTrafficForTests returns the session's sending key, IV, epoch and next sequence, and its sid.
func SessionTrafficForTests(s *A2AR2Session) (key, iv, sid []byte, epoch uint32, seq uint64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.send.key, s.send.iv, s.sid, s.sendEpoch, s.sendSeq
}

// SessionMasterSecretForTests returns MS of the current epoch.
func SessionMasterSecretForTests(s *A2AR2Session) []byte {
	s.mu.Lock()
	defer s.mu.Unlock()
	return bytes.Clone(s.ms)
}

func (i *A2AR2Initiator) TranscriptForTests() (entries, hashes [][]byte) {
	return i.transcript.entries, i.transcript.hashes
}

func (r *A2AR2Responder) TranscriptForTests() (entries, hashes [][]byte) {
	return r.transcript.entries, r.transcript.hashes
}

// ResponderWelcomeSecretsForTests returns the responder's hs_r2i and hs_i2r after OnHello.
func ResponderWelcomeSecretsForTests(r *A2AR2Responder) (hsR2I, hsI2R []byte) {
	return bytes.Clone(r.schedule.hsR2I), bytes.Clone(r.schedule.hsI2R)
}

// ReplaceResponderWelcomeForTests makes the responder continue as if it had sent welcome instead of the WELCOME it
// produced: it re-encapsulates to the HELLO's key with eseed, checks that the recorded ciphertext is that
// encapsulation, rebuilds the transcript from the recorded HELLO and WELCOME (opening the sealed part with the
// derived hs_r2i) and keeps the handshake secrets. It is how a consumer replays a recorded run as the responder.
func ReplaceResponderWelcomeForTests(r *A2AR2Responder, hello, welcome, eseed []byte) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	hobj, e1, err := a2aR2IngestObject(hello, A2AR2MaxMessageBytes)
	if err != nil {
		return err
	}
	parsed, aerr := parseHello(hobj, func(id string) bool { _, ok := r.locals[id]; return ok })
	if aerr != nil {
		return aerr
	}
	wobj, _, err := a2aR2IngestObject(welcome, A2AR2MaxMessageBytes)
	if err != nil {
		return err
	}
	ss, ct, err := xwingEncapsulate(parsed.publicKey, eseed)
	if err != nil {
		return err
	}
	if recorded, _ := b64Field(wobj["kem_ciphertext_b64"], XWingCiphertextSize); !bytes.Equal(recorded, ct) {
		return fmt.Errorf("the recorded kem_ciphertext_b64 is not the encapsulation with the recorded eseed")
	}
	e2, _ := a2aR2Canonical(without(wobj, "sealed_b64"))
	t := newA2AR2Transcript()
	t.add(e1)
	th2 := t.add(e2)
	sched := handshakeSecrets(ss, th2)
	sealed, _ := b64Field(wobj["sealed_b64"], -1)
	traffic, err := newA2AR2Traffic(sched.hsR2I)
	if err != nil {
		return err
	}
	opened, aerr := openSealed(traffic.aead, traffic.iv, th2, sealed, welcomeIdentityMembers)
	if aerr != nil {
		return aerr
	}
	e3, _ := a2aR2Canonical(opened.identity)
	e4, _ := a2aR2Canonical(opened.auth)
	t.add(e3)
	t.add(e4)
	t.add(opened.finished)
	r.transcript, r.schedule = t, sched
	r.local = r.locals[parsed.responderAgentID]
	r.tier, _ = opened.identity["resolved_security_tier"].(string)
	r.state, r.failed = hsSent, nil
	return nil
}

// ReplaceInitiatorHelloForTests makes the initiator continue as if it had sent hello, from the X-Wing seed that
// made its kem_share.
func ReplaceInitiatorHelloForTests(i *A2AR2Initiator, hello, seed []byte) error {
	i.mu.Lock()
	defer i.mu.Unlock()
	obj, e1, err := a2aR2IngestObject(hello, A2AR2MaxMessageBytes)
	if err != nil {
		return err
	}
	key, err := xwingKeyFromSeed(seed)
	if err != nil {
		return err
	}
	share, _ := obj["kem_share"].(map[string]interface{})
	if recorded, _ := b64Field(share["public_key_b64"], XWingPublicKeySize); !bytes.Equal(recorded, key.pk) {
		return fmt.Errorf("the recorded kem_share is not the key of the recorded seed")
	}
	t := newA2AR2Transcript()
	t.add(e1)
	i.transcript, i.key, i.hello = t, key, append([]byte{}, hello...)
	i.state, i.failed = hsSent, nil
	return nil
}

// XWingErrorKindForTests names an X-Wing refusal as the shared vectors do.
func XWingErrorKindForTests(err error) string {
	switch {
	case err == nil:
		return ""
	case errors.Is(err, errXWingAllZero):
		return "x25519_zero"
	case errors.Is(err, errXWingKeyCheck):
		return "encapsulation_key_check"
	case errors.Is(err, errXWingSize):
		return "wrong_size"
	}
	return "other: " + err.Error()
}

// Transcript0ForTests is TH(0), the hash of the label alone.
func Transcript0ForTests() []byte { return newA2AR2Transcript().h.Sum(nil) }

// SessionFromSecretsForTests is a session established with the given epoch-0 secrets at now (a fixed clock), with
// no lifetime cap within a year and a revocation source that always answers not_revoked.
func SessionFromSecretsForTests(initiator bool, sid, apI2R, apR2I, ms []byte, now time.Time) (*A2AR2Session, error) {
	cfg := &a2aR2Config{
		maxRevocationAge: A2AR2DefaultMaxRevocationAgeSeconds * time.Second,
		skew:             A2AR2DefaultClockSkewSeconds * time.Second,
		now:              func() time.Time { return now },
		revocation: func(s RevocationSubjectSet) json.RawMessage {
			return json.RawMessage(`{"checked_at":"` + now.UTC().Format(time.RFC3339) + `","agents":{},"keys":{}}`)
		},
	}
	sched := &a2aR2Schedule{ms: bytes.Clone(ms), apI2R: bytes.Clone(apI2R), apR2I: bytes.Clone(apR2I), sid: bytes.Clone(sid)}
	peer := &a2aR2Peer{expiresAt: now.Add(365 * 24 * time.Hour), subjects: RevocationSubjectSet{AgentIDs: []string{}, Kids: []string{}}, checkedAt: now}
	return newA2AR2Session(initiator, cfg, a2aR2SystemRandom{}, sched, peer, "routine", A2AR2DefaultRekeyInterval, now)
}

// A2AR2RandomForTests is the randomness interface, which only the test build may replace (contract § 13.4).
type A2AR2RandomForTests = a2aR2Random

// SetInitiatorRandomForTests replaces the initiator's randomness (and its sessions') before Hello.
func SetInitiatorRandomForTests(i *A2AR2Initiator, r A2AR2RandomForTests) {
	i.mu.Lock()
	defer i.mu.Unlock()
	i.random = r
}

// SetResponderRandomForTests replaces the responder's randomness (and its sessions') before OnHello.
func SetResponderRandomForTests(r *A2AR2Responder, rnd A2AR2RandomForTests) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.random = rnd
}
