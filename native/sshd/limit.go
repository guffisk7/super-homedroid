package main

import (
	"net"
	"net/netip"
	"sync"
)

// perPeer is how many of the 64 connections one address may hold, so that a single device that opens
// connections and says nothing can't keep everyone else out.
const perPeer = 32

type peerLimit struct {
	sync.Mutex
	open map[string]int
}

func (p *peerLimit) enter(peer string) bool {
	p.Lock()
	defer p.Unlock()
	if p.open[peer] >= perPeer {
		return false
	}
	p.open[peer]++
	return true
}

func (p *peerLimit) leave(peer string) {
	p.Lock()
	defer p.Unlock()
	if p.open[peer]--; p.open[peer] <= 0 {
		delete(p.open, peer)
	}
}

// peerOf is the address without its port. A device has a whole /64 of IPv6 addresses to choose from: they count as one.
func peerOf(a net.Addr) string {
	host, _, err := net.SplitHostPort(a.String())
	if err != nil {
		return a.String()
	}
	ip, err := netip.ParseAddr(host)
	if err != nil {
		return host
	}
	if ip = ip.Unmap(); ip.Is4() {
		return ip.String()
	}
	prefix, _ := ip.WithZone("").Prefix(64)
	return prefix.String()
}
