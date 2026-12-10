package auth

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"net/url"
	"testing"
)

func sign(token, secret string) string {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(token))
	return url.QueryEscape(token + "." + base64.StdEncoding.EncodeToString(mac.Sum(nil)))
}

func TestVerifyCookieValue(t *testing.T) {
	v := sign("abc123", "s3cret")
	if tok, ok := VerifyCookieValue(v, "s3cret"); !ok || tok != "abc123" {
		t.Fatalf("valid cookie rejected: %q %v", tok, ok)
	}
	if _, ok := VerifyCookieValue(v, "other"); ok {
		t.Fatal("accepted cookie signed with another secret")
	}
	if _, ok := VerifyCookieValue("abc123.bogus", "s3cret"); ok {
		t.Fatal("accepted bad signature")
	}
	if _, ok := VerifyCookieValue("abc123", "s3cret"); ok {
		t.Fatal("accepted unsigned cookie")
	}
}
