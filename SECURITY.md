# Security

Please report security problems privately, through **[Report a vulnerability](https://github.com/frz14/opendex/security/advisories/new)** on GitHub. Don't open a public issue. Say what an attacker could do and how to reproduce it.

We care most about:

- anything that makes a user sign, or pay for, something other than what the swap panel shows
- a trade, price or pool that opendex accepts but the chain doesn't support
- a profile accepted from a wallet that may not sign it
- script running from a coin's name, image, links or description
- a way to read the RPC key, or to make a stranger's requests spend its credits without limit

The site never asks for a seed phrase or private key. opendex has not had an outside security audit.
