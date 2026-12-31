package v2

import (
	"bytes"
	"testing"
)

// The secret may be a slice of a larger buffer: what follows it there stays as it was.
func TestDeriveRekeyedSessionKeyKeepsTheCallersBuffer(t *testing.T) {
	oldKey := bytes.Repeat([]byte{1}, 32)
	want := DeriveRekeyedSessionKey(oldKey, bytes.Repeat([]byte{2}, 32), "s")
	buf := append(bytes.Repeat([]byte{2}, 32), bytes.Repeat([]byte{3}, 96)...)
	if got := DeriveRekeyedSessionKey(oldKey, buf[:32], "s"); !bytes.Equal(got, want) {
		t.Errorf("key %x, want %x", got, want)
	}
	if !bytes.Equal(buf[32:], bytes.Repeat([]byte{3}, 96)) {
		t.Errorf("the buffer after the secret changed: %x", buf[32:])
	}
}
