# Security Policy

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Use GitHub's private vulnerability reporting: go to the **Security** tab of
this repository and choose **Report a vulnerability**. That opens a private
advisory visible only to the maintainers.

Please include what you did, what happened, and what you expected. A proof of
concept helps, but a clear description is enough — do not feel you need an
exploit to report something.

This is a small research project without a dedicated security team, so expect
a first reply within about a week rather than within hours. If something is
actively being exploited, say so in the title.

## Scope

This repository holds the application code. The deployed instance runs field
hardware in Ghana and is not a testing target: please do not attempt to
access, disrupt or publish data from the live system, or probe the production
MQTT broker. Report what you find in the code and let the maintainers verify
it against production themselves.

## Known and accepted weaknesses

These are already understood. Reporting them is not necessary, though a
concrete exploitation path that goes beyond what is described here is welcome.

**MQTT publishing is unauthenticated.** The field devices have no credentials
in their firmware yet, so the broker accepts anonymous publishes. An ACL makes
anonymous access publish-only — nobody can subscribe and harvest the network's
readings — but a spoofed reading is possible for anyone who can reach the
broker. Fixing it properly means per-device credentials and TLS, which is a
firmware rollout rather than a config change.

**An old database password is in the git history.** It was committed early in
the project, has since been rotated, and the database is no longer reachable
from outside the server. The history was deliberately left intact rather than
rewritten.

## What this project does not hold

No payment data and no clinical records. The database holds mosquito counts,
environmental sensor readings, device metadata, and dashboard user accounts
(email addresses and password hashes).
