package v2_test

// dcp-a2a/r2 primitives: X-Wing (the draft's own test vectors, a second implementation, the all-zero and size
// refusals, the FIPS 203 check), the labelled HKDF, the transcript hash and the record nonce and AAD.

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/sha3"
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/cloudflare/circl/kem/xwing"

	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

// writeXWingHex writes one value as the draft's spec/test-vectors.txt does (the format circl's test reproduces).
func writeXWingHex(w io.Writer, prefix string, val []byte) {
	const indent, width = "  ", 74
	h := hex.EncodeToString(val)
	if len(prefix)+len(h)+5 < width {
		fmt.Fprintf(w, "%s     %s\n", prefix, h)
		return
	}
	fmt.Fprintf(w, "%s\n", prefix)
	for len(h) != 0 {
		n := min(len(h), width-len(indent))
		fmt.Fprintf(w, "%s%s\n", indent, h[:n])
		h = h[n:]
	}
}

// TestA2AR2XWingDraftVectors regenerates the draft's test-vectors.txt (seeds from SHAKE128 of the empty string)
// with this implementation and compares its SHAKE128 checksum with the published one.
func TestA2AR2XWingDraftVectors(t *testing.T) {
	stream := sha3.NewSHAKE128()
	var w bytes.Buffer
	for i := 0; i < 3; i++ {
		seed := make([]byte, 32)
		stream.Read(seed)
		writeXWingHex(&w, "seed", seed)
		pk, err := v2.XWingKeyFromSeedForTests(seed)
		if err != nil {
			t.Fatal(err)
		}
		writeXWingHex(&w, "sk", seed)
		writeXWingHex(&w, "pk", pk)
		eseed := make([]byte, 64)
		stream.Read(eseed)
		writeXWingHex(&w, "eseed", eseed)
		ss, ct, err := v2.XWingEncapsulateForTests(pk, eseed)
		if err != nil {
			t.Fatal(err)
		}
		writeXWingHex(&w, "ct", ct)
		writeXWingHex(&w, "ss", ss)
		ss2, err := v2.XWingDecapsulateForTests(seed, ct)
		if err != nil || !bytes.Equal(ss, ss2) {
			t.Fatalf("decapsulation: %v", err)
		}
		w.WriteString("\n")
	}
	sum := sha3.SumSHAKE128(w.Bytes(), 32)
	if got, want := hex.EncodeToString(sum), "1bcd0057d861d6b866239936cadcaeee1ec0164dedc181c386e9e54fe46156fe"; got != want {
		t.Fatalf("checksum of the regenerated draft vectors = %s, want %s", got, want)
	}
}

// TestA2AR2XWingAgreesWithCircl compares key generation, encapsulation and decapsulation with an independent
// implementation on random inputs (circl is not used by the SDK for X-Wing: it does not refuse the all-zero output).
func TestA2AR2XWingAgreesWithCircl(t *testing.T) {
	stream := sha3.NewSHAKE256()
	stream.Write([]byte("dcp-a2a-r2 x-wing cross-check"))
	for i := 0; i < 8; i++ {
		seed, eseed := make([]byte, 32), make([]byte, 64)
		stream.Read(seed)
		stream.Read(eseed)
		pk, err := v2.XWingKeyFromSeedForTests(seed)
		if err != nil {
			t.Fatal(err)
		}
		_, theirPK := xwing.DeriveKeyPairPacked(seed)
		if !bytes.Equal(pk, theirPK) {
			t.Fatalf("case %d: public keys differ", i)
		}
		ss, ct, err := v2.XWingEncapsulateForTests(pk, eseed)
		if err != nil {
			t.Fatal(err)
		}
		theirSS, theirCT, err := xwing.Encapsulate(pk, eseed)
		if err != nil || !bytes.Equal(ss, theirSS) || !bytes.Equal(ct, theirCT) {
			t.Fatalf("case %d: encapsulations differ (%v)", i, err)
		}
		if got := xwing.Decapsulate(ct, seed); !bytes.Equal(got, ss) {
			t.Fatalf("case %d: circl decapsulates another secret", i)
		}
	}
}

func TestA2AR2XWingRandomRoundTrip(t *testing.T) {
	seed := bytes.Repeat([]byte{7}, 32)
	pk, err := v2.XWingKeyFromSeedForTests(seed)
	if err != nil {
		t.Fatal(err)
	}
	if len(pk) != v2.XWingPublicKeySize {
		t.Fatalf("pk is %d bytes", len(pk))
	}
	ss, ct, err := v2.XWingEncapsulateForTests(pk, nil)
	if err != nil || len(ct) != v2.XWingCiphertextSize || len(ss) != 32 {
		t.Fatalf("encapsulate: %v (%d, %d)", err, len(ct), len(ss))
	}
	ss2, err := v2.XWingDecapsulateForTests(seed, ct)
	if err != nil || !bytes.Equal(ss, ss2) {
		t.Fatalf("decapsulate: %v", err)
	}
}

// lowOrderX25519 are u-coordinates whose X25519 output is all zero for every clamped scalar.
var lowOrderX25519 = map[string][]byte{
	"zero": make([]byte, 32),
	"one":  append([]byte{1}, make([]byte, 31)...),
	"p-1":  append(append([]byte{0xec}, bytes.Repeat([]byte{0xff}, 30)...), 0x7f),
	"p":    append(append([]byte{0xed}, bytes.Repeat([]byte{0xff}, 30)...), 0x7f),
	"p+1":  append(append([]byte{0xee}, bytes.Repeat([]byte{0xff}, 30)...), 0x7f),
}

func TestA2AR2XWingRefusesAllZeroX25519(t *testing.T) {
	seed := bytes.Repeat([]byte{9}, 32)
	pk, _ := v2.XWingKeyFromSeedForTests(seed)
	eseed := bytes.Repeat([]byte{3}, 64)
	_, ct, err := v2.XWingEncapsulateForTests(pk, eseed)
	if err != nil {
		t.Fatal(err)
	}
	for name, u := range lowOrderX25519 {
		bad := append(append([]byte{}, pk[:1184]...), u...)
		if _, _, err := v2.XWingEncapsulateForTests(bad, eseed); !v2.IsXWingAllZeroForTests(err) {
			t.Errorf("encapsulation to pk_X %s: %v, want the all-zero refusal", name, err)
		}
		if _, _, err := v2.XWingEncapsulateForTests(bad, nil); !v2.IsXWingAllZeroForTests(err) {
			t.Errorf("random encapsulation to pk_X %s: %v, want the all-zero refusal", name, err)
		}
		badCT := append(append([]byte{}, ct[:1088]...), u...)
		if _, err := v2.XWingDecapsulateForTests(seed, badCT); !v2.IsXWingAllZeroForTests(err) {
			t.Errorf("decapsulation of ct_X %s: %v, want the all-zero refusal", name, err)
		}
	}
}

func TestA2AR2XWingRefusesWrongSizesAndBadKeys(t *testing.T) {
	seed := bytes.Repeat([]byte{5}, 32)
	pk, _ := v2.XWingKeyFromSeedForTests(seed)
	_, ct, _ := v2.XWingEncapsulateForTests(pk, nil)
	if _, err := v2.XWingKeyFromSeedForTests(seed[:31]); err == nil {
		t.Error("a 31-byte seed was accepted")
	}
	if _, _, err := v2.XWingEncapsulateForTests(pk[:1215], nil); err == nil {
		t.Error("a 1215-byte public key was accepted")
	}
	if _, _, err := v2.XWingEncapsulateForTests(append(pk, 0), nil); err == nil {
		t.Error("a 1217-byte public key was accepted")
	}
	if _, _, err := v2.XWingEncapsulateForTests(pk, make([]byte, 63)); err == nil {
		t.Error("a 63-byte encapsulation seed was accepted")
	}
	if _, err := v2.XWingDecapsulateForTests(seed, ct[:1119]); err == nil {
		t.Error("a 1119-byte ciphertext was accepted")
	}
	// FIPS 203 § 7.2: the first coefficient of pk_M set to 4095 ≥ q fails the modulus check.
	bad := append([]byte{}, pk...)
	bad[0], bad[1] = 0xff, bad[1]|0x0f
	if _, _, err := v2.XWingEncapsulateForTests(bad, nil); err == nil || !strings.Contains(err.Error(), "FIPS 203") {
		t.Errorf("an encapsulation key failing the modulus check: %v", err)
	}
}

func TestA2AR2XWingCombiner(t *testing.T) {
	ssM, ssX, ctX, pkX := bytes.Repeat([]byte{1}, 32), bytes.Repeat([]byte{2}, 32), bytes.Repeat([]byte{3}, 32), bytes.Repeat([]byte{4}, 32)
	h := sha3.New256()
	for _, p := range [][]byte{ssM, ssX, ctX, pkX, []byte(`\.//^\`)} {
		h.Write(p)
	}
	if got := v2.XWingCombinerForTests(ssM, ssX, ctX, pkX); !bytes.Equal(got, h.Sum(nil)) {
		t.Fatal("combiner differs from SHA3-256(ss_M ∥ ss_X ∥ ct_X ∥ pk_X ∥ label)")
	}
}

// hkdfExpandRFC5869 is HKDF-Expand written out from RFC 5869 § 2.3.
func hkdfExpandRFC5869(prk, info []byte, n int) []byte {
	var out, prev []byte
	for i := byte(1); len(out) < n; i++ {
		m := hmac.New(sha256.New, prk)
		m.Write(prev)
		m.Write(info)
		m.Write([]byte{i})
		prev = m.Sum(nil)
		out = append(out, prev...)
	}
	return out[:n]
}

func TestA2AR2HKDFLabels(t *testing.T) {
	secret := bytes.Repeat([]byte{0x42}, 32)
	context := bytes.Repeat([]byte{0x17}, 32)
	for _, label := range []string{"i hs traffic", "r hs traffic", "derived", "i ap traffic", "r ap traffic", "session id", "key", "iv", "finished"} {
		for _, n := range []int{12, 32} {
			full := "dcp-a2a-r2 " + label
			info := binary.BigEndian.AppendUint16(nil, uint16(n))
			info = append(info, byte(len(full)))
			info = append(info, full...)
			info = append(info, byte(len(context)))
			info = append(info, context...)
			if got, want := v2.HKDFExpandLabelForTests(secret, label, context, n), hkdfExpandRFC5869(secret, info, n); !bytes.Equal(got, want) {
				t.Errorf("%s/%d: got %x want %x", label, n, got, want)
			}
		}
	}
	// The layout of one info string, byte for byte: u16be(32) ∥ u8(22) ∥ "dcp-a2a-r2 session id" ∥ u8(0).
	want := hkdfExpandRFC5869(secret, append(append([]byte{0x00, 0x20, 21}, "dcp-a2a-r2 session id"...), 0x00), 32)
	if got := v2.HKDFExpandLabelForTests(secret, "session id", nil, 32); !bytes.Equal(got, want) {
		t.Fatalf("empty-context label: got %x want %x", got, want)
	}
	// HKDF-Extract is HMAC(salt, IKM).
	m := hmac.New(sha256.New, make([]byte, 32))
	m.Write(secret)
	if got := v2.HKDFExtractForTests(make([]byte, 32), secret); !bytes.Equal(got, m.Sum(nil)) {
		t.Fatal("HKDF-Extract differs from HMAC(salt, IKM)")
	}
}

func TestA2AR2TranscriptHash(t *testing.T) {
	var entries [][]byte
	for k := 1; k <= 9; k++ {
		entries = append(entries, bytes.Repeat([]byte{byte(k)}, k*7))
	}
	hashes := v2.TranscriptHashesForTests(entries)
	for k := 1; k <= 9; k++ {
		buf := append([]byte("dcp-a2a-r2 transcript"), 0)
		for _, e := range entries[:k] {
			buf = binary.BigEndian.AppendUint32(buf, uint32(len(e)))
			buf = append(buf, e...)
		}
		if want := sha256.Sum256(buf); !bytes.Equal(hashes[k-1], want[:]) {
			t.Errorf("TH(%d) differs", k)
		}
	}
}

func TestA2AR2KeyScheduleShape(t *testing.T) {
	ss, th2, th9 := bytes.Repeat([]byte{1}, 32), bytes.Repeat([]byte{2}, 32), bytes.Repeat([]byte{9}, 32)
	s := v2.ScheduleForTests(ss, th2, th9)
	m := hmac.New(sha256.New, make([]byte, 32))
	m.Write(ss)
	if !bytes.Equal(s.HS, m.Sum(nil)) {
		t.Fatal("HS is not HKDF-Extract(0^32, ss)")
	}
	empty := sha256.Sum256(nil)
	if !bytes.Equal(s.Derived, v2.HKDFExpandLabelForTests(s.HS, "derived", empty[:], 32)) {
		t.Fatal("derived salt")
	}
	m = hmac.New(sha256.New, s.Derived)
	m.Write(make([]byte, 32))
	if !bytes.Equal(s.MS, m.Sum(nil)) {
		t.Fatal("MS is not HKDF-Extract(derived, 0^32)")
	}
	if !bytes.Equal(s.SID, v2.HKDFExpandLabelForTests(s.MS, "session id", th9, 32)) {
		t.Fatal("sid")
	}
	if bytes.Equal(s.HsI2R, s.HsR2I) || bytes.Equal(s.ApI2R, s.ApR2I) || len(s.HsI2RIV) != 12 || len(s.ApR2IKey) != 32 {
		t.Fatal("per-direction secrets")
	}
}

func TestA2AR2RecordNonceAndAAD(t *testing.T) {
	iv, _ := hex.DecodeString("000102030405060708090a0b")
	if got := hex.EncodeToString(v2.RecordNonceForTests(iv, 0x0102030405060708)); got != "00010203050705030d0f0d03" {
		t.Errorf("nonce = %s", got)
	}
	sid := bytes.Repeat([]byte{0xab}, 32)
	aad := v2.RecordAADForTests(sid, 0x02, 7, 42)
	want := append(append([]byte("dcp-a2a-r2 record"), 0), sid...)
	want = append(want, 0x02, 0, 0, 0, 7, 0, 0, 0, 0, 0, 0, 0, 42)
	if !bytes.Equal(aad, want) {
		t.Errorf("aad = %x", aad)
	}
}

func TestA2AR2TimesAreWholeSeconds(t *testing.T) {
	at := time.Date(2026, 12, 1, 10, 0, 1, 999_000_000, time.FixedZone("x", 3600))
	if got := v2.TimeForTests(at); got != "2026-12-01T09:00:01Z" {
		t.Fatalf("%s: UTC, whole seconds, rounded down", got)
	}
}
