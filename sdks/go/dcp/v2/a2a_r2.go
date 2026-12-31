package v2

// dcp-a2a/r2: the signature-authenticated handshake that replaces DCP-04 § 3 (docs/proposals/a2a-handshake-r2,
// implementation contract of 01/12/2026). The initiator sends A2A_HELLO with an ephemeral X-Wing key; the
// responder answers A2A_WELCOME with the encapsulation and its sealed identity, composite signature and Finished;
// the initiator answers A2A_CONFIRM with its own; the responder opens the session with an encrypted
// `established` record. Each side authenticates the other as the pair (human_id, agent_id) of an admitted bundle
// (A2AR2Policy). Nothing here takes a session key from the caller, and the r1 helpers of a2a.go are unchanged.
//
// Not in this implementation: resumption (an `extensions.resumption` member is ignored like any other), delegation
// (a non-null identity.delegation is refused with mandate_verification_failed), directory pinning (the caller
// passes the expected pair) and HelloRetry. The handshake timeout is the caller's.

import (
	"crypto/rand"
	"encoding/hex"
	"slices"
	"sync"
	"time"
)

// A2AR2Local is a local agent: its pair, its signed V2 bundle and the passport keys it signs the handshake with.
type A2AR2Local struct {
	AgentID string
	HumanID string
	// SignedBundle is the JSON of the agent's signed V2 bundle; its passport lists both keys.
	SignedBundle []byte
	// ClassicalKey is an ed25519 passport key and PQKey an ml-dsa-65 passport key.
	ClassicalKey CompositeKeyInfo
	PQKey        CompositeKeyInfo
}

// a2aR2Random supplies the randomness of a handshake and of its rekeys: crypto/rand outside the tests. It is not
// part of the public options (implementation contract § 13.4); only the test build can replace it, for
// reproducible runs and the shared vectors (a2a_r2_export_test.go).
type a2aR2Random interface {
	// XWingSeed returns the 32-byte seed of an ephemeral X-Wing key (the initiator's HELLO and rekeys), in a slice
	// of its own: the caller erases it once used.
	XWingSeed() ([]byte, error)
	// EncapsulationSeed returns the 64-byte X-Wing encapsulation randomness (the responder's WELCOME and rekey
	// responses): the ML-KEM message, then the X25519 ephemeral scalar. nil lets the standard library draw it.
	EncapsulationSeed() ([]byte, error)
	// Nonce returns a 32-byte HELLO or WELCOME nonce.
	Nonce() ([]byte, error)
}

type a2aR2SystemRandom struct{}

func randomBytes(n int) ([]byte, error) {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		return nil, err
	}
	return b, nil
}

func (a2aR2SystemRandom) XWingSeed() ([]byte, error)         { return randomBytes(XWingSeedSize) }
func (a2aR2SystemRandom) EncapsulationSeed() ([]byte, error) { return nil, nil }
func (a2aR2SystemRandom) Nonce() ([]byte, error)             { return randomBytes(32) }

// a2aR2LocalIdentity is a checked A2AR2Local.
type a2aR2LocalIdentity struct {
	pair      A2AR2Pair
	bundle    map[string]interface{}
	classical CompositeKeyInfo
	pq        CompositeKeyInfo
}

// newLocalIdentity checks that the bundle passes the ingress and names the pair, and that both keys are passport
// keys of the right algorithm.
func newLocalIdentity(l A2AR2Local) (*a2aR2LocalIdentity, error) {
	if l.ClassicalKey.Alg == "" {
		l.ClassicalKey.Alg = "ed25519"
	}
	if l.PQKey.Alg == "" {
		l.PQKey.Alg = "ml-dsa-65"
	}
	if _, ok := stringOfLength(l.AgentID, 256); !ok || l.HumanID == "" {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the local agent needs an agent id of 1 to 256 bytes and a human id")
	}
	if l.ClassicalKey.Alg != "ed25519" || l.PQKey.Alg != "ml-dsa-65" {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the local keys must be ed25519 and ml-dsa-65")
	}
	sb, _, err := a2aR2IngestObject(l.SignedBundle, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the local bundle: %v", err)
	}
	bundle, _ := sb["bundle"].(map[string]interface{})
	if artifactPayload(bundle, "agent_passport")["agent_id"] != l.AgentID ||
		artifactPayload(bundle, "responsible_principal_record")["human_id"] != l.HumanID {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the local bundle does not name the local agent and principal")
	}
	keys := payloadKeys(bundle, "agent_passport", "keys")
	for _, k := range []CompositeKeyInfo{l.ClassicalKey, l.PQKey} {
		entry := findKeyByKid(keys, k.Kid)
		if entry == nil || entry["alg"] != k.Alg || (k.PublicKeyB64 != "" && entry["public_key_b64"] != k.PublicKeyB64) {
			return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the local key %s is not a %s key of the passport", k.Kid, k.Alg)
		}
	}
	return &a2aR2LocalIdentity{
		pair:      A2AR2Pair{HumanID: l.HumanID, AgentID: l.AgentID},
		bundle:    sb,
		classical: l.ClassicalKey,
		pq:        l.PQKey,
	}, nil
}

func checkTier(tier string) (string, error) {
	if tier == "" {
		return "routine", nil
	}
	if a2aR2TierRank(tier) < 0 {
		return "", a2aR2Err(A2AR2CodeInvalidArgument, "%s is not a security tier", printable(tier))
	}
	return tier, nil
}

// rekeyIntervalOf reads a rekey interval: nil is 1000; a value outside [1, 2^24] is a configuration error (zero is
// not a meaningful interval).
func rekeyIntervalOf(n *int) (int, error) {
	if n == nil {
		return A2AR2DefaultRekeyInterval, nil
	}
	if *n < 1 || *n > a2aR2MaxRecordSeq {
		return 0, a2aR2Err(A2AR2CodeInvalidArgument, "the rekey interval must be from 1 to 2^24")
	}
	return *n, nil
}

// a2aR2Handshake is the state both roles share.
type a2aR2Handshake struct {
	mu         sync.Mutex
	cfg        *a2aR2Config
	random     a2aR2Random
	local      *a2aR2LocalIdentity
	transcript *a2aR2Transcript
	schedule   *a2aR2Schedule
	state      int
	failed     error
}

const (
	hsNew = iota
	hsSent
	hsDone
)

func (h *a2aR2Handshake) fail(err *A2AR2Error) error {
	h.failed = err
	if h.schedule != nil {
		h.schedule.eraseHandshake()
	}
	return err
}

// ── Initiator ──

// A2AR2InitiatorConfig configures an initiator.
type A2AR2InitiatorConfig struct {
	Registry *AlgorithmRegistry
	Local    A2AR2Local
	// ExpectedPeer is the pair the initiator means to reach; HELLO asks for ExpectedPeer.AgentID.
	ExpectedPeer A2AR2Pair
	Policy       A2AR2Policy
	// MinTier is the initiator's minimum security tier. "": routine.
	MinTier string
	// RequestedCapabilities are the capabilities the initiator asks for (signed, in CONFIRM).
	RequestedCapabilities []string
	// Extensions is the HELLO's extensions object; nil sends {}.
	Extensions map[string]interface{}
	// RekeyInterval is the number of records after which RekeyDue reports true, from 1 to 2^24. nil: 1000.
	RekeyInterval *int
}

// A2AR2Initiator runs one handshake as initiator: Hello, OnWelcome, OnEstablished.
type A2AR2Initiator struct {
	a2aR2Handshake
	expected      A2AR2Pair
	minTier       string
	requested     []string
	extensions    map[string]interface{}
	rekeyInterval int
	key           *xwingKey
	hello         []byte
	session       *A2AR2Session
}

// NewA2AR2Initiator checks the configuration and returns an initiator for one handshake.
func NewA2AR2Initiator(c A2AR2InitiatorConfig) (*A2AR2Initiator, error) {
	cfg, err := newA2AR2Config(c.Registry, c.Policy)
	if err != nil {
		return nil, err
	}
	local, err := newLocalIdentity(c.Local)
	if err != nil {
		return nil, err
	}
	tier, err := checkTier(c.MinTier)
	if err != nil {
		return nil, err
	}
	interval, err := rekeyIntervalOf(c.RekeyInterval)
	if err != nil {
		return nil, err
	}
	if c.ExpectedPeer.HumanID == "" {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the expected peer needs a human id")
	}
	if _, ok := stringOfLength(c.ExpectedPeer.AgentID, 256); !ok {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the expected peer needs an agent id of 1 to 256 bytes")
	}
	requested := slices.Clone(c.RequestedCapabilities)
	if requested == nil {
		requested = []string{}
	}
	extensions := c.Extensions
	if extensions == nil {
		extensions = map[string]interface{}{}
	}
	return &A2AR2Initiator{
		a2aR2Handshake: a2aR2Handshake{cfg: cfg, random: a2aR2SystemRandom{}, local: local, transcript: newA2AR2Transcript()},
		expected:       c.ExpectedPeer,
		minTier:        tier,
		requested:      requested,
		extensions:     extensions,
		rekeyInterval:  interval,
	}, nil
}

// Hello returns A2A_HELLO. A second call returns the same bytes (a retransmission).
func (i *A2AR2Initiator) Hello() ([]byte, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.failed != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidState, "the handshake has failed")
	}
	if i.hello != nil {
		return slices.Clone(i.hello), nil
	}
	seed, err := i.random.XWingSeed()
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "randomness: %v", err)
	}
	key, err := xwingKeyFromSeed(seed) // copies the seed
	clear(seed)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "%v", err)
	}
	nonce, err := i.random.Nonce()
	if err != nil || len(nonce) != 32 {
		key.erase()
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "randomness: a 32-byte nonce is required")
	}
	hello, err := a2aR2Encode(map[string]interface{}{
		"type":               "A2A_HELLO",
		"protocols":          []interface{}{A2AR2Protocol},
		"suites":             []interface{}{A2AR2Suite},
		"signature_suites":   []interface{}{A2AR2SignatureSuite},
		"kem_share":          map[string]interface{}{"suite": A2AR2Suite, "public_key_b64": b64(key.pk)},
		"nonce":              hex.EncodeToString(nonce),
		"responder_agent_id": i.expected.AgentID,
		"min_security_tier":  i.minTier,
		"extensions":         i.extensions,
	}, A2AR2MaxMessageBytes)
	if err != nil {
		key.erase()
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "HELLO: %v", err)
	}
	i.key = key
	i.transcript.add(hello)
	i.hello = hello
	i.state = hsSent
	return slices.Clone(hello), nil
}

// OnWelcome processes A2A_WELCOME (or the responder's A2A_REJECT) and returns A2A_CONFIRM. Any failure is an
// *A2AR2Error and ends the handshake; the initiator sends nothing then.
func (i *A2AR2Initiator) OnWelcome(data []byte) ([]byte, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.failed != nil || i.state != hsSent {
		return nil, a2aR2Err(A2AR2CodeInvalidState, "OnWelcome is not expected now")
	}
	confirm, aerr := i.onWelcome(data)
	if aerr != nil {
		return nil, i.fail(aerr)
	}
	i.state = hsDone
	return confirm, nil
}

var (
	welcomeIdentityMembers = []string{"agent_id", "bundle", "signature_suite", "accepted_signature_suites", "resolved_security_tier"}
	confirmIdentityMembers = []string{"agent_id", "bundle", "signature_suite", "requested_capabilities"}
)

func (i *A2AR2Initiator) onWelcome(data []byte) ([]byte, *A2AR2Error) {
	defer func() { i.key.erase(); i.key = nil }()
	// Codes of the implementation contract § 12.3: a malformed clear part is unsupported_protocol, a wrong suite
	// or ciphertext unsupported_suite, a failed decapsulation and anything wrong in the sealed part
	// authentication_failed.
	obj, _, err := a2aR2IngestObject(data, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "WELCOME: %v", err)
	}
	if rejected := a2aR2RejectOf(obj); rejected != nil {
		return nil, rejected
	}
	if obj["type"] != "A2A_WELCOME" {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "the message is not an A2A_WELCOME")
	}
	if bad := membersCheck(obj, []string{"type", "protocol", "suite", "nonce", "kem_ciphertext_b64", "sealed_b64"}, []string{"extensions"}); bad != "" {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "WELCOME: %s", bad)
	}
	if obj["protocol"] != A2AR2Protocol {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "WELCOME: protocol is not the one offered")
	}
	if obj["suite"] != A2AR2Suite {
		return nil, a2aR2Err(A2AR2CodeUnsupportedSuite, "WELCOME: suite is not the suite of kem_share")
	}
	if nonce, ok := obj["nonce"].(string); !ok || !a2aR2HexPattern.MatchString(nonce) {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "WELCOME: nonce is not 64 lowercase hex characters")
	}
	if ext, present := obj["extensions"]; present {
		if _, ok := ext.(map[string]interface{}); !ok {
			return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "WELCOME: extensions is not an object")
		}
	}
	ct, ok := b64Field(obj["kem_ciphertext_b64"], XWingCiphertextSize)
	if !ok {
		return nil, a2aR2Err(A2AR2CodeUnsupportedSuite, "WELCOME: kem_ciphertext_b64 is not canonical base64 of %d bytes", XWingCiphertextSize)
	}
	sealed, ok := b64Field(obj["sealed_b64"], -1)
	if !ok || len(sealed) < a2aR2TagSize {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "WELCOME: sealed_b64 is not canonical base64 of a sealed part")
	}
	clearPart, err := a2aR2Canonical(without(obj, "sealed_b64"))
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "WELCOME: %v", err)
	}
	th2 := i.transcript.add(clearPart)

	ss, err := xwingDecapsulate(i.key, ct)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "WELCOME: %v", err)
	}
	i.schedule = handshakeSecrets(ss, th2)
	clear(ss)
	r2i, err := newA2AR2Traffic(i.schedule.hsR2I)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "%v", err)
	}
	defer r2i.erase()
	opened, aerr := openSealed(r2i.aead, r2i.iv, th2, sealed, welcomeIdentityMembers)
	if aerr != nil {
		return nil, aerr
	}
	e3, err3 := a2aR2Canonical(opened.identity)
	e4, err4 := a2aR2Canonical(opened.auth)
	if err3 != nil || err4 != nil {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the sealed members cannot be canonicalized")
	}
	th3 := i.transcript.add(e3)
	th4 := i.transcript.add(e4)

	if opened.identity["signature_suite"] != A2AR2SignatureSuite {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "identity.signature_suite is not one the initiator offered")
	}
	if accepted, ok := offerList(opened.identity["accepted_signature_suites"]); !ok || !slices.Contains(accepted, A2AR2SignatureSuite) {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "identity.accepted_signature_suites does not list the signature suite")
	}
	tier, _ := opened.identity["resolved_security_tier"].(string)
	if a2aR2TierRank(tier) < a2aR2TierRank(i.minTier) {
		return nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the resolved security tier is below the initiator's minimum")
	}

	now := i.cfg.instant()
	hsR2I := i.schedule.hsR2I
	peer, aerr := i.cfg.authenticate(a2aR2AuthInput{
		identity:     opened.identity,
		auth:         opened.auth,
		role:         "responder",
		signatureTH:  th3,
		finishedOK:   func() bool { return finishedEqual(opened.finished, finishedMAC(hsR2I, th4)) },
		localAgentID: i.local.pair.AgentID,
		expected:     &i.expected,
	}, now)
	if aerr != nil {
		return nil, aerr
	}
	i.transcript.add(opened.finished)

	// CONFIRM.
	clearConfirm := map[string]interface{}{"type": "A2A_CONFIRM", "protocol": A2AR2Protocol}
	e6, _ := a2aR2Canonical(clearConfirm)
	th6 := i.transcript.add(e6)
	identity := map[string]interface{}{
		"agent_id":               i.local.pair.AgentID,
		"bundle":                 i.local.bundle,
		"signature_suite":        A2AR2SignatureSuite,
		"requested_capabilities": toInterfaces(i.requested),
	}
	e7, err := a2aR2Encode(identity, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the local identity: %v", err)
	}
	th7 := i.transcript.add(e7)
	auth, err := a2aR2Sign(i.cfg.registry, i.local, "initiator", th7)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "signing: %v", err)
	}
	e8, _ := a2aR2Canonical(auth)
	th8 := i.transcript.add(e8)
	finished := finishedMAC(i.schedule.hsI2R, th8)
	th9 := i.transcript.add(finished)
	plaintext, err := a2aR2Encode(map[string]interface{}{"identity": identity, "auth": auth, "finished_b64": b64(finished)}, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "CONFIRM: %v", err)
	}
	i2r, err := newA2AR2Traffic(i.schedule.hsI2R)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "%v", err)
	}
	defer i2r.erase()
	clearConfirm["sealed_b64"] = b64(i2r.aead.Seal(nil, i2r.iv, plaintext, th6))
	confirm, err := a2aR2Encode(clearConfirm, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "CONFIRM: %v", err)
	}

	i.schedule.applicationSecrets(th9)
	i.schedule.eraseHandshake()
	session, err := newA2AR2Session(true, i.cfg, i.random, i.schedule, peer, tier, i.rekeyInterval, now)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "%v", err)
	}
	session.requested = slices.Clone(i.requested)
	i.session = session
	return confirm, nil
}

// OnEstablished opens the responder's `established` record (the first r2i record of epoch 0), or takes its
// A2A_REJECT, and returns the session. A record that cannot be opened or a body that does not match the handshake
// is authentication_failed.
func (i *A2AR2Initiator) OnEstablished(record []byte) (*A2AR2Session, error) {
	i.mu.Lock()
	defer i.mu.Unlock()
	if i.failed != nil || i.state != hsDone || i.session == nil {
		return nil, a2aR2Err(A2AR2CodeInvalidState, "OnEstablished is not expected now")
	}
	if obj, _, err := a2aR2IngestObject(record, A2AR2MaxRecordBytes); err == nil {
		if rejected := a2aR2RejectOf(obj); rejected != nil {
			i.session.mu.Lock()
			i.session.closeNow()
			i.session.mu.Unlock()
			i.session, i.failed = nil, rejected
			return nil, rejected
		}
	}
	if err := i.session.receiveEstablished(record); err != nil {
		aerr := a2aR2Err(A2AR2CodeAuthenticationFailed, "the established record is refused: %s: %s", err.Code, err.Message)
		i.session, i.failed = nil, aerr
		return nil, aerr
	}
	session := i.session
	i.session = nil
	return session, nil
}

// ── Responder ──

// A2AR2ResponderConfig configures a responder.
type A2AR2ResponderConfig struct {
	Registry *AlgorithmRegistry
	// Locals are the agents hosted here, by agent id.
	Locals map[string]A2AR2Local
	Policy A2AR2Policy
	// MinTier is the responder's minimum security tier. "": routine.
	MinTier string
	// AcceptPeer decides whether an authenticated initiator pair may open a session. nil accepts.
	AcceptPeer func(peer A2AR2Pair) bool
	// AcceptCapabilities chooses the accepted capabilities; its answer is deduplicated and limited to the requested
	// ones. nil: the requested capabilities the initiator's passport lists. Either way in the requested order.
	AcceptCapabilities func(peer A2AR2Pair, requested, passportCapabilities []string) []string
	// RekeyInterval is announced in `established`, from 1 to 2^24. nil: 1000.
	RekeyInterval *int
}

// A2AR2Responder runs one handshake as responder: OnHello, OnConfirm.
type A2AR2Responder struct {
	a2aR2Handshake
	locals        map[string]*a2aR2LocalIdentity
	minTier       string
	acceptPeer    func(A2AR2Pair) bool
	acceptCaps    func(A2AR2Pair, []string, []string) []string
	rekeyInterval int
	tier          string
}

// NewA2AR2Responder checks the configuration and returns a responder for one handshake.
func NewA2AR2Responder(c A2AR2ResponderConfig) (*A2AR2Responder, error) {
	cfg, err := newA2AR2Config(c.Registry, c.Policy)
	if err != nil {
		return nil, err
	}
	if len(c.Locals) == 0 {
		return nil, a2aR2Err(A2AR2CodeInvalidArgument, "the responder hosts no agent")
	}
	locals := make(map[string]*a2aR2LocalIdentity, len(c.Locals))
	for id, l := range c.Locals {
		local, err := newLocalIdentity(l)
		if err != nil {
			return nil, err
		}
		if local.pair.AgentID != id {
			return nil, a2aR2Err(A2AR2CodeInvalidArgument, "Locals[%s] names agent %s", printable(id), printable(local.pair.AgentID))
		}
		locals[id] = local
	}
	tier, err := checkTier(c.MinTier)
	if err != nil {
		return nil, err
	}
	interval, err := rekeyIntervalOf(c.RekeyInterval)
	if err != nil {
		return nil, err
	}
	return &A2AR2Responder{
		a2aR2Handshake: a2aR2Handshake{cfg: cfg, random: a2aR2SystemRandom{}, transcript: newA2AR2Transcript()},
		locals:         locals,
		minTier:        tier,
		acceptPeer:     c.AcceptPeer,
		acceptCaps:     c.AcceptCapabilities,
		rekeyInterval:  interval,
	}, nil
}

// OnHello processes A2A_HELLO. It returns A2A_WELCOME, or, with an *A2AR2Error, the A2A_REJECT to send (nil when
// nothing is to be sent).
func (r *A2AR2Responder) OnHello(data []byte) ([]byte, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.failed != nil || r.state != hsNew {
		return nil, a2aR2Err(A2AR2CodeInvalidState, "OnHello is not expected now")
	}
	welcome, aerr := r.onHello(data)
	if aerr != nil {
		return a2aR2Reject(aerr.Code), r.fail(aerr)
	}
	r.state = hsSent
	return welcome, nil
}

func (r *A2AR2Responder) onHello(data []byte) ([]byte, *A2AR2Error) {
	obj, e1, err := a2aR2IngestObject(data, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeUnsupportedProtocol, "HELLO: %v", err)
	}
	hello, aerr := parseHello(obj, func(id string) bool { _, ok := r.locals[id]; return ok })
	if aerr != nil {
		return nil, aerr
	}
	r.local = r.locals[hello.responderAgentID]
	r.transcript.add(e1)

	nonce, err := r.random.Nonce()
	if err != nil || len(nonce) != 32 {
		return nil, a2aR2Err(A2AR2CodeBusy, "randomness: a 32-byte nonce is required")
	}
	eseed, err := r.random.EncapsulationSeed()
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeBusy, "randomness: %v", err)
	}
	ss, ct, err := xwingEncapsulate(hello.publicKey, eseed) // reads eseed; the caller's buffer is not modified
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeUnsupportedSuite, "HELLO: %v", err)
	}
	clearWelcome := map[string]interface{}{
		"type":               "A2A_WELCOME",
		"protocol":           A2AR2Protocol,
		"suite":              A2AR2Suite,
		"nonce":              hex.EncodeToString(nonce),
		"kem_ciphertext_b64": b64(ct),
		"extensions":         map[string]interface{}{},
	}
	e2, _ := a2aR2Canonical(clearWelcome)
	th2 := r.transcript.add(e2)
	r.schedule = handshakeSecrets(ss, th2)
	clear(ss)

	r.tier = a2aR2Tiers[max(a2aR2TierRank(hello.minTier), a2aR2TierRank(r.minTier))]
	identity := map[string]interface{}{
		"agent_id":                  r.local.pair.AgentID,
		"bundle":                    r.local.bundle,
		"signature_suite":           A2AR2SignatureSuite,
		"accepted_signature_suites": []interface{}{A2AR2SignatureSuite},
		"resolved_security_tier":    r.tier,
	}
	e3, err := a2aR2Encode(identity, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeBusy, "the local identity: %v", err)
	}
	th3 := r.transcript.add(e3)
	auth, err := a2aR2Sign(r.cfg.registry, r.local, "responder", th3)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeBusy, "signing: %v", err)
	}
	e4, _ := a2aR2Canonical(auth)
	th4 := r.transcript.add(e4)
	finished := finishedMAC(r.schedule.hsR2I, th4)
	r.transcript.add(finished)
	plaintext, err := a2aR2Encode(map[string]interface{}{"identity": identity, "auth": auth, "finished_b64": b64(finished)}, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeBusy, "WELCOME: %v", err)
	}
	r2i, err := newA2AR2Traffic(r.schedule.hsR2I)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeBusy, "%v", err)
	}
	defer r2i.erase()
	clearWelcome["sealed_b64"] = b64(r2i.aead.Seal(nil, r2i.iv, plaintext, th2))
	welcome, err := a2aR2Encode(clearWelcome, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, a2aR2Err(A2AR2CodeBusy, "WELCOME: %v", err)
	}
	return welcome, nil
}

// OnConfirm processes A2A_CONFIRM. It returns the session and the `established` record to send, or, with an
// *A2AR2Error, the A2A_REJECT to send (nil when nothing is to be sent: the initiator's own A2A_REJECT).
func (r *A2AR2Responder) OnConfirm(data []byte) (*A2AR2Session, []byte, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.failed != nil || r.state != hsSent {
		return nil, nil, a2aR2Err(A2AR2CodeInvalidState, "OnConfirm is not expected now")
	}
	session, established, aerr := r.onConfirm(data)
	if aerr != nil {
		var reject []byte
		if !aerr.Remote {
			reject = a2aR2Reject(aerr.Code)
		}
		return nil, reject, r.fail(aerr)
	}
	r.state = hsDone
	return session, established, nil
}

func (r *A2AR2Responder) onConfirm(data []byte) (*A2AR2Session, []byte, *A2AR2Error) {
	obj, _, err := a2aR2IngestObject(data, A2AR2MaxMessageBytes)
	if err != nil {
		return nil, nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "CONFIRM: %v", err)
	}
	if rejected := a2aR2RejectOf(obj); rejected != nil {
		return nil, nil, rejected
	}
	if obj["type"] != "A2A_CONFIRM" || obj["protocol"] != A2AR2Protocol {
		return nil, nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the message is not an r2 A2A_CONFIRM")
	}
	if bad := membersCheck(obj, []string{"type", "protocol", "sealed_b64"}, nil); bad != "" {
		return nil, nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "CONFIRM: %s", bad)
	}
	sealed, ok := b64Field(obj["sealed_b64"], -1)
	if !ok || len(sealed) < a2aR2TagSize {
		return nil, nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "CONFIRM: sealed_b64 is not canonical base64 of a sealed part")
	}
	e6, _ := a2aR2Canonical(without(obj, "sealed_b64"))
	th6 := r.transcript.add(e6)
	i2r, err := newA2AR2Traffic(r.schedule.hsI2R)
	if err != nil {
		return nil, nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "%v", err)
	}
	defer i2r.erase()
	opened, aerr := openSealed(i2r.aead, i2r.iv, th6, sealed, confirmIdentityMembers)
	if aerr != nil {
		return nil, nil, aerr
	}
	e7, err7 := a2aR2Canonical(opened.identity)
	e8, err8 := a2aR2Canonical(opened.auth)
	if err7 != nil || err8 != nil {
		return nil, nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "the sealed members cannot be canonicalized")
	}
	th7 := r.transcript.add(e7)
	th8 := r.transcript.add(e8)
	if opened.identity["signature_suite"] != A2AR2SignatureSuite {
		return nil, nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "identity.signature_suite is not an accepted signature suite")
	}
	requested, ok := stringArray(opened.identity["requested_capabilities"])
	if !ok {
		return nil, nil, a2aR2Err(A2AR2CodeAuthenticationFailed, "identity.requested_capabilities is not an array of strings")
	}

	now := r.cfg.instant()
	hsI2R := r.schedule.hsI2R
	peer, aerr := r.cfg.authenticate(a2aR2AuthInput{
		identity:     opened.identity,
		auth:         opened.auth,
		role:         "initiator",
		signatureTH:  th7,
		finishedOK:   func() bool { return finishedEqual(opened.finished, finishedMAC(hsI2R, th8)) },
		localAgentID: r.local.pair.AgentID,
		accept:       r.acceptPeer,
	}, now)
	if aerr != nil {
		return nil, nil, aerr
	}
	th9 := r.transcript.add(opened.finished)
	r.schedule.applicationSecrets(th9)
	r.schedule.eraseHandshake()

	// Accepted capabilities: deduplicated and limited to the requested ones, in the requested order (§ 13.7).
	chosen := peer.capabilities
	if r.acceptCaps != nil {
		chosen = r.acceptCaps(peer.pair, slices.Clone(requested), slices.Clone(peer.capabilities))
	}
	accepted := []string{}
	for _, c := range requested {
		if slices.Contains(chosen, c) && !slices.Contains(accepted, c) {
			accepted = append(accepted, c)
		}
	}
	session, err := newA2AR2Session(false, r.cfg, r.random, r.schedule, peer, r.tier, r.rekeyInterval, now)
	if err != nil {
		return nil, nil, a2aR2Err(A2AR2CodeBusy, "%v", err)
	}
	session.accepted = accepted
	session.requested = requested
	established, err := session.sendEstablished(now)
	if err != nil {
		return nil, nil, a2aR2Err(A2AR2CodeBusy, "%v", err)
	}
	return session, established, nil
}

// expiresAtOf is the session's lifetime cap at establishment.
// The cap is rounded down to whole seconds, so the responder's own cap equals the session_expires_at it announces.
func expiresAtOf(peer *a2aR2Peer, cfg *a2aR2Config, now time.Time) time.Time {
	expires := peer.expiresAt
	if cfg.hasMaxSession && now.Add(cfg.maxSession).Before(expires) {
		expires = now.Add(cfg.maxSession)
	}
	return expires.UTC().Truncate(time.Second)
}
