package store

import "testing"

func TestTruncateRunes(t *testing.T) {
	for n, want := range []string{"", "A", "A世", "A世🌍", "A世🌍א", "A世🌍א"} {
		if got := truncate("A世🌍א", n); got != want {
			t.Errorf("truncate to %d = %q, want %q", n, got, want)
		}
	}
}
