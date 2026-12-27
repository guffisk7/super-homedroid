package main

import (
	"net"
	"testing"
)

func TestOneAddressCannotTakeEveryConnection(t *testing.T) {
	p := peerLimit{open: map[string]int{}}
	for i := 0; i < perPeer; i++ {
		if !p.enter("192.168.1.9") {
			t.Fatalf("connection %d was refused", i+1)
		}
	}
	if p.enter("192.168.1.9") {
		t.Fatal("one address got more than its share")
	}
	if !p.enter("192.168.1.10") {
		t.Fatal("another address was refused")
	}
	p.leave("192.168.1.9")
	if !p.enter("192.168.1.9") {
		t.Fatal("a place that became free was not given out")
	}
	for i := 0; i < perPeer; i++ {
		p.leave("192.168.1.9")
	}
	p.leave("192.168.1.10")
	if len(p.open) != 0 {
		t.Fatalf("addresses that left are still remembered: %v", p.open)
	}
}

func TestPeerOf(t *testing.T) {
	for in, want := range map[string]string{
		"192.168.1.9:51000":          "192.168.1.9",
		"[::ffff:192.168.1.9]:51000": "192.168.1.9",
		"[2001:db8:1:2:3::4]:22":     "2001:db8:1:2::/64",
		"[2001:db8:1:2:ffff::9]:22":  "2001:db8:1:2::/64",
		"[fe80::1%wlan0]:22":         "fe80::/64",
	} {
		a, err := net.ResolveTCPAddr("tcp", in)
		if err != nil && in[1] != 'f' {
			t.Fatal(err)
		}
		if a == nil {
			a = &net.TCPAddr{IP: net.ParseIP("fe80::1"), Zone: "wlan0", Port: 22}
		}
		if got := peerOf(a); got != want {
			t.Errorf("%s: %s, want %s", in, got, want)
		}
	}
}
