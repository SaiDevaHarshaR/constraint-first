# V15.2 platform verification

Tested against the extracted V15.1 release, not a live deployment. API compatibility 15.0; build revision 15.2-platform.

- Final Python suite: 175 tests and 8 subtests passed (32.42 s). New platform module tests cover RSA ID-token validation, nonce and state replay, browser binding, actual local HTTP OIDC flow with mocked exchange, old-password-session rejection and unlink revocation, subscription status/price/signature/dedup and quota transitions using a fake provider, disabled live configuration, signed plugin tamper and authorization, outbox lease/retry/recovery, encrypted backup restore and tampering, external-inference policy, public coverage unknowns, private evidence and call-plan preflight. No external calls.
- JavaScript: 151 passed, including tiered pricing and artifact reconstruction, paired-block bootstrap and hierarchical posterior. Core tests preceded the final UI-only coverage addition; new code was checked in Chromium and static validation.
- 13 existing UI fixture scripts exited 0. Initial combined run timed out; independent bounded rerun completed. Fixtures are DOM doubles, not rendered browser tests.
- Both existing native offline Chromium suites passed. The extended Select suite also passed with the new modal, synthetic evidence inventory and native hierarchical diagnostic worker on a narrow viewport. API responses mocked; no live identity provider, catalog, model execution or payment call.
- Static checks: 216 unique HTML IDs, labels/ARIA targets, assets/imports and JavaScript syntax. Does not establish full accessibility or contrast conformance.
- Tests used the installed environment; a clean installation of all pinned requirements, vulnerability scans in CI, Kubernetes deployment, regional placement, live Stripe and IdP behavior, external alert receiver, real full-catalog performance, independent security audit and SOC 2 review remain unverified.

The prior public evidence pack remains historical, incomplete and configuration-specific. Unknown endpoint measurements stay unknown. Native SAML, multi-replica HA and arbitrary executable plugins are not delivered. No production certification or live commercial activation. See PLATFORM-UPDATE.md for exact scope and acceptance gates.

Raw logs: verification/platform-backend-tests.txt, platform-node-tests.txt, platform-dom-tests.txt, platform-browser-tests.txt, platform-native-new.txt, platform-static.txt and platform-new-tests.txt.
