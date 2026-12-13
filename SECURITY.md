# Security Policy

## Supported versions

Security fixes are applied to the current default branch. Deployments should use a currently supported Node.js LTS release and install from the committed lockfile.

## Reporting a vulnerability

Do not report vulnerabilities in public issues. Contact the project owner through the private security reporting channel configured for this repository. If no private reporting channel is configured, ask a maintainer for a private contact before sharing exploit details. Include the affected route or component, impact, and safe reproduction steps; redact real user data and credentials.

## Response and handling

Maintainers should acknowledge reports promptly, reproduce issues in an isolated environment, coordinate a fix and disclosure timeline with the reporter, and avoid testing production without authorization. Revoke exposed credentials through the owning provider and review access logs. A code fix alone does not remediate a credential that has already leaked.

## Security controls

See `docs/security/DEPLOYMENT_CHECKLIST.md` for deployment controls and `docs/security/SECURITY_AUDIT.md` for the repository review and open findings. Do not send production secrets or user data in issues, CI logs, or diagnostic bundles.
