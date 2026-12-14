# Security / compliance acceptance gates (not a certification)

| Control area | Product control | Acceptance evidence required from operator |
|---|---|---|
| Identity & access | Invited accounts, optional OIDC-only, subject provisioning, session revocation, workspace roles | IdP integration, MFA policy at IdP, joiner/mover/leaver and privileged-access reviews |
| Governance | Append-only application records, independent approvals, audit hashes, external checkpoint export | Administrator threat model, immutable independent log sink, retention and auditor sampling |
| Data confidentiality | Private scope checks, encrypted provider keys, encrypted backup, strict inference block | Key custody and rotation, encrypted volume and region/vendor review, data classification/deletion and egress policies |
| Availability & recovery | Health checks, bounded quotas/jobs, recovery tools and outbox retry | Durable host and monitored alerts, restore drills, measured RPO/RTO, redundancy and capacity testing |
| Change & vulnerability management | Tests, manifests, dependency/source scan workflow | Run scans against exact image, remediate findings, approval evidence, dependency/SBOM and patch process |
| Incident response | Audit and delivery receipts | Operational ownership, response/communication plan and tabletop drill |
| External assurance | No self-certification | Independent penetration test and authorized auditor's SOC 2 scope, control design and operating-effectiveness assessment |

Do not represent tests, a hash chain or this checklist as an independent security audit. Database administrators can modify SQLite or triggers. External backups/checkpoints and independent controls are required to detect that threat. The GitHub scanning workflow is a proposed gate and has not been executed here. No SOC 2 report is supplied.
