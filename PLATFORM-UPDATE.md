# Constraint First 15.2 — Platform implementation

API compatibility remains 15.0. `/health` must report `build_revision: 15.2-platform`.

## Apply manually

Copy the contents of `replacement-files/` into the 15.1 project root. Preserve the private `.env`, storage directory and original provider-key encryption secret. Do not overwrite existing databases. Run `python -m pip install -r backend/requirements.txt`, `npm test`, and the backend test suite in an isolated environment. Start via `python run.py`. No external account, payment service or provider call is needed for the local calculator. Optional integrations are disabled unless an authorized operator configures them.

## Coverage and external acceptance boundaries

| Target | Implemented in source | Still requires external acceptance |
|---|---|---|
| Real-model evidence | Public coverage inventory with historical exact/provisional matches and cached provider metadata; scoped private actual benchmark archive; fixed-endpoint golden-set preflight checks call quota without executing; direct Select validation handoff. Existing benchmark/latency imports and evidence gates retained. | Current attributable quality and matched-load timing measurements for most live endpoints remain unavailable. No scores or intervals invented. Free-only execution is retained. |
| SSO | OIDC authorization code + PKCE + nonce + browser-bound expiring single-use state; RS256 checks; explicit issuer/subject provisioning; SSO-only blocks existing password sessions; unlink revokes sessions. | Configure and verify against an actual IdP. SAML uses an external SAML-to-OIDC broker; no native SAML service provider, SCIM or organization-specific IdP routing. |
| Volume tiers | Actual ranking uses reviewed marginal and all-units USD monthly per-model tariff lines. Provider/region scope enforced; signed imports, snapshot/export reproducibility. | Actual vendor contracts, regional and account-shared volume discounts require review. No tax/FX engine or organization-wide tier allocation. |
| Joint uncertainty | Paired-block bootstrap preserves cost/quality/timing dependence; hierarchical beta-binomial approximate grid posterior on disjoint strata; native worker, reproducible seeds, export. | Requires representative paired data, exchangeability and exact protocol. Not arbitrary multivariate production forecasts. Mean of block P95s is not pooled request P95. |
| Infrastructure and DR | Durable storage preflight, authenticated encrypted backup/restore with integrity and tamper checks, single-active regional Kubernetes example, strict external inference block, optional isolation policy. | Actual HA is not implemented: SQLite remains single active writer. Region placement, cross-region backup policy, recovery objectives and failover require a host. No claim of data-residency certification. |
| Security/compliance | Identity, billing and plugin negative tests; application audit controls retained; dependency/source scanning workflow, compliance control inventory and DR test. | Independent penetration test, organizational SOC 2 audit, evidence collection and legal review not performed. Scanning workflow has not run on CI. |
| Operations | Existing observations, baseline rules, scheduled probes and spend tracking; persistent signed at-least-once alert outbox with leases, retry backoff, recovery events and delivery status; optional catalog refresh and subscription reconciliation. | Real telemetry, provider probes, external webhook delivery and continuous uptime unverified. |
| Extensibility | Versioned signed data-plugin protocol, pinned Ed25519 keys/operations, SDK example, typed tariff/quality/latency imports, provenance. | Full executable third-party plugin marketplace/sandbox is not implemented; intentionally no arbitrary plugin execution. |
| Commercial | Disabled-by-default recurring subscription adapter, Stripe checkout, signed and deduplicated events, authoritative subscription fetch, expiry/reconciliation, server-derived plan, optional plugin gate and existing quota differences. | Actual payment configuration, live subscription/cancellation/portal workflow, tax/refunds and paid operational acceptance require authorized operator. No real charge or subscription created. |

## Research tools

Select > Platform research tools. Load observed catalog coverage; open private archived measurements after signing in; select a real workspace model to validate. Open Volume tariffs & plugins in cost assumptions. Open Joint uncertainty & hierarchical inference in methodology. Synthetic input examples are under `examples/platform/`; never use their values as real provider terms or model measurements.

Tariff token brackets use **millions of tokens**; request brackets use individual requests. A tariff applies to the exact attached card's provider and region for one model-month. No shared-account aggregation. Negotiated percentage discount cannot stack with the tariff. Review actual source and contract terms before attaching.

For signed plugin bundles, operator registry `CONSTRAINT_PLUGIN_PUBLIC_KEYS_JSON` maps a plugin ID to an object with base64 raw Ed25519 `public_key`, permitted `kinds`, and permitted `versions`. See `backend/plugin_registry.py` for exact envelope. Signature proves signer/bytes, not applicability or truth. The example SDK signs using a previously provisioned key; external code never runs in the app. Do not commit keys.

Private `/platform/measured-evidence` reports actual archived live-benchmark summaries without prompts/answers, subject to ownership/team permission. `/platform/evidence-plan` accepts the existing benchmark request schema and returns the exact dataset version/hash and bounded planned call count; it never starts a run. Public inventory deliberately excludes private records. Use existing Evaluations to execute after consent.

## Authorized-operator-only configuration

OIDC: `OIDC_ENABLED`, `OIDC_ONLY`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_AUTHORIZATION_URL`, `OIDC_TOKEN_URL`, `OIDC_JWKS_URL`, `OIDC_ORIGIN`. All endpoints are explicitly pinned HTTPS URLs. Existing invited users must be provisioned before linking an exact subject using `backend/enterprise_identity.py`. No email auto-link. The native app consumes OIDC, including organizations that already broker SAML into OIDC. Reference: OpenID Connect Core 1.0, https://openid.net/specs/openid-connect-core-1_0.html.

Recurring billing remains off. Test/live modes are deliberately isolated. Relevant settings are `SUBSCRIPTIONS_MODE`, `STRIPE_SUBSCRIPTION_SECRET_KEY`, `STRIPE_SUBSCRIPTION_PRICE_ID`, `STRIPE_SUBSCRIPTION_WEBHOOK_SECRET`, `SUBSCRIPTION_ORIGIN`, `SUBSCRIPTION_RECONCILE_ENABLED`, `CONSTRAINT_PAID_PLUGIN_GATE`. Live mode requires explicit operator approval and durable storage preflight; no activation is included. Stripe events use `/billing/subscription-webhook`. Only provider-confirmed active status and recent verification grant the plan; redirect alone never grants access. Abandoned checkout and subscription cancellation/restart currently require operator reconciliation. The adapter pins Stripe's Basil API period fields; see https://docs.stripe.com/changelog/basil/2025-03-31/deprecate-subscription-current-period-start-and-end.

Maintenance switches: `CATALOG_AUTO_REFRESH_ENABLED`, `ALERT_DELIVERY_ENABLED`, `ALERT_WEBHOOK_URL`, `ALERT_WEBHOOK_SECRET` (fixed HTTPS and strong independently generated secret). Event signature is HMAC-SHA256 over ASCII timestamp + dot + raw JSON body. Receivers must enforce timestamp/replay policy, deduplicate event ID, and order transitions by `occurred_at`. HTTP 2xx is receiver acknowledgement, not human delivery. Existing scheduler remains separately opt-in. No notification is sent until an operator enables it.

## Disaster recovery and data control

Stop writes before backup. Use `backend/encrypted_backup.py backup SOURCE NEW_ARCHIVE` and `restore ARCHIVE NEW_DIRECTORY` with an independently held `BACKUP_ENCRYPTION_KEY`. The CLI bounds archive size, verifies authenticated encryption, validates manifest and SQLite integrity, never restores over existing records, and requires the original separate provider-key encryption secret. Stage restore on an isolated host, measure actual recovery time and check audit checkpoints before cutover. Keep encrypted backups and audit checkpoints outside the application host. Temporary plaintext staging is removed but not secure-erased; use encrypted disk. Backup encryption is not storage encryption.

`deploy/single-active.example.yaml` is an operator-reviewed template only. Do not scale replicas over SQLite. A durable disk and tested backup improve durability, not HA. A proper multi-node architecture requires transactional shared database migration, distributed coordination/quotas, load testing, region-pinned networking and failover drills. `CONSTRAINT_REQUIRE_DATA_RESIDENCY=1` requires a declared host region and blocks all external inference; it does not verify hosting geography. Optional isolated egress example blocks all pod outbound networking where enforced by the cluster CNI. Do not enable external SSO/billing/probes/alerts in isolated mode. For regular mode, explicitly review destinations and legal/data residency requirements; this app cannot guarantee OpenRouter/provider processing region.

## Security and compliance evidence

Use `SECURITY-ACCEPTANCE.md` as a control and external-review checklist, not as a certificate. Independent auditor findings, SOC 2 scope, access reviews, change management, vendor reviews, incident exercises, recovery and operating evidence remain organization responsibilities.

No deployment, live inference, billing, external notification or enterprise audit was performed by this release.
