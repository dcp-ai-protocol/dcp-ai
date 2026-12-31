package dcp

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	v2 "github.com/dcp-ai-protocol/dcp-ai/sdks/go/v2/dcp/v2"
)

// The receipts of MCP tool calls in tests/interop/v2/mcp_receipt_vectors.json, from the TypeScript and the Python
// package. A short receipt is a delta over the one before it; put together they are an ordinary signed bundle, so the
// verifier needs nothing new.
func TestMCPReceiptVectors(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "..", "..", "tests", "interop", "v2", "mcp_receipt_vectors.json"))
	if err != nil {
		t.Fatal(err)
	}
	var vectors struct {
		VerificationTime time.Time `json:"verification_time"`
		Series           []struct {
			Producer string `json:"producer"`
			Calls    []struct {
				Hybrid bool `json:"hybrid"`
				Result struct {
					Meta struct {
						Receipt struct {
							Mode   string `json:"mode"`
							Bundle struct {
								Bundle    map[string]json.RawMessage `json:"bundle"`
								Signature json.RawMessage            `json:"signature"`
							} `json:"bundle"`
							Delta struct {
								Entries   []json.RawMessage `json:"new_audit_entries"`
								Manifest  json.RawMessage   `json:"updated_manifest"`
								Signature json.RawMessage   `json:"signature"`
							} `json:"delta"`
						} `json:"org.dcp-ai/receipt"`
					} `json:"_meta"`
				} `json:"result"`
			} `json:"calls"`
		} `json:"series"`
	}
	if err := json.Unmarshal(data, &vectors); err != nil {
		t.Fatal(err)
	}
	if len(vectors.Series) != 2 {
		t.Fatalf("%d series, want 2", len(vectors.Series))
	}
	strict := v2.DefaultVerifierPolicy()
	strict.DefaultMode, strict.RiskOverrides = "hybrid_required", nil

	for _, series := range vectors.Series {
		var held map[string]json.RawMessage
		var entries []json.RawMessage
		for i, call := range series.Calls {
			receipt := call.Result.Meta.Receipt
			signature := receipt.Delta.Signature
			if receipt.Mode == "full" {
				held, signature = receipt.Bundle.Bundle, receipt.Bundle.Signature
				if err := json.Unmarshal(held["audit_entries"], &entries); err != nil {
					t.Fatal(err)
				}
			} else {
				entries = append(entries, receipt.Delta.Entries...)
				held["manifest"] = receipt.Delta.Manifest
			}
			if len(entries) != i+1 {
				t.Fatalf("%s %d: %d audit entries", series.Producer, i, len(entries))
			}
			verify := func(entries []json.RawMessage, policy v2.VerifierPolicy) *v2.V2VerificationResult {
				var err error
				if held["audit_entries"], err = json.Marshal(entries); err != nil {
					t.Fatal(err)
				}
				signed, err := json.Marshal(map[string]interface{}{"bundle": held, "signature": signature})
				if err != nil {
					t.Fatal(err)
				}
				return v2.VerifySignedBundleV2At(newRegistry(), signed, policy, vectors.VerificationTime)
			}
			if r := verify(entries, v2.DefaultVerifierPolicy()); !r.Verified {
				t.Errorf("%s %d: %v", series.Producer, i, r.Errors)
			}
			if r := verify(entries, strict); r.Verified != call.Hybrid {
				t.Errorf("%s %d under hybrid_required: %v, want %v", series.Producer, i, r.Verified, call.Hybrid)
			}
			if i > 0 && verify(entries[1:], v2.DefaultVerifierPolicy()).Verified {
				t.Errorf("%s %d: verified without its first entry", series.Producer, i)
			}
		}
	}
}
