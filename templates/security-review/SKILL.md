---
name: security-review
description: The security checklist of this project, read in full by the security reviewer when it reviews a change.
---

# Security review

What must hold in this project, one section per category of the security reviewer's checklist. In each section, replace the text in angle brackets with the facts of the code and the files to read. A category the project does not have says `Not applicable` and when it would start to apply.

## Tenant isolation

Every read and write is scoped to the tenant of the caller, and an id taken from the request never reaches the data of another tenant.

- Isolation key: <the field or claim that identifies the tenant and where it comes from>
- Files to read: <where the key is resolved and where the queries apply it>

## Authorization

Every endpoint, job and action enforces the required role or permission on the server. A check in the screens alone does not count.

- Roles and permissions: <who may do what>
- Files to read: <the authentication and authorization guards and where the routes apply them>

## Input bounds

Every input is validated and bounded at the boundary, before it drives a query, a loop, a file or an outbound call.

- Validation: <the schema or validator of each boundary, and the size and page limits>
- Files to read: <the boundary schemas and where they are applied>

## Raw queries

Queries go through the data access layer. A raw query uses only the parameterised API, never interpolated input.

- Allowed raw query API: <name it, or say that raw queries are not allowed>
- Files to read: <the data access layer>

## Secrets

No secret, token or credential appears in code, fixtures, logs or error messages.

- Source of secrets: <environment or secret store>
- Files to read: <the configuration loading and the logger setup>

## Webhooks and outbound calls

An inbound webhook is verified before any parsing or side effect. An outbound call goes only to allowed destinations, with bounded input and a handled failure.

- Webhooks and their verification: <each one>
- Allowed destinations: <each one>
- Files to read: <the webhook handlers and the outbound clients>

## Personal data

No personal data appears in logs, and none flows to a third party these rules do not name.

- Personal data held: <which fields>
- Third parties that may receive it: <which, and what they receive>
- Files to read: <the models that hold it and the clients that send it>
