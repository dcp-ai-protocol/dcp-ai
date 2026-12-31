package v2

import (
	"bytes"
	"encoding/base64"
	"testing"
)

// A message whose iv is missing or not 12 bytes long is refused with an error, and the session goes on.
func TestDecryptMessageRefusesIVLengths(t *testing.T) {
	key := bytes.Repeat([]byte{7}, 32)
	sender := &A2ASession{SessionID: "s", AgentIDLocal: "a", AgentIDRemote: "b", SessionKey: key, Status: "active"}
	receiver := &A2ASession{SessionID: "s", AgentIDLocal: "b", AgentIDRemote: "a", SessionKey: key, Status: "active"}
	msg, err := EncryptMessage(sender, map[string]interface{}{"n": 1})
	if err != nil {
		t.Fatal(err)
	}
	good := msg["iv"]
	for _, iv := range []interface{}{nil, "", base64.StdEncoding.EncodeToString(make([]byte, 11)), base64.StdEncoding.EncodeToString(make([]byte, 13))} {
		msg["iv"] = iv
		if _, err := DecryptMessage(receiver, msg); err == nil {
			t.Errorf("iv %v accepted", iv)
		}
	}
	msg["iv"] = good
	if _, err := DecryptMessage(receiver, msg); err != nil {
		t.Fatalf("the genuine message after the refused ones: %v", err)
	}
}
