package main

import "testing"

func TestParseQuotaArg(t *testing.T) {
	q, err := parseQuotaArg("default")
	if err != nil || q != nil {
		t.Fatalf("default: got (%v, %v), want (nil, nil)", q, err)
	}
	q, err = parseQuotaArg("DEFAULT")
	if err != nil || q != nil {
		t.Fatalf("DEFAULT: got (%v, %v), want (nil, nil)", q, err)
	}
	for _, raw := range []string{"unlimited", "UNLIMITED", "0"} {
		q, err := parseQuotaArg(raw)
		if err != nil || q == nil || *q != 0 {
			t.Fatalf("%q: got (%v, %v), want (&0, nil)", raw, q, err)
		}
	}
	q, err = parseQuotaArg("50GiB")
	if err != nil || q == nil || *q != 50<<30 {
		t.Fatalf("50GiB: got (%v, %v), want (&%d, nil)", q, err, int64(50<<30))
	}
	for _, raw := range []string{"", "lots", "-1"} {
		if _, err := parseQuotaArg(raw); err == nil {
			t.Fatalf("%q: expected error", raw)
		}
	}
}
