# Infrastructure

Terraform for the Azure hosting. Two roots, both on
remote state in a storage account that allows Entra auth only.

| Root                  | Applied by               | Creates                                                                                                                                            |
| --------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `terraform/bootstrap` | the owner, locally, once | state storage, the application resource group, the deploy identity (`tecken-cd`) with two OIDC federated credentials and one role scoped to the RG |
| `terraform/main`      | the owner, locally       | the app identity, the Container Apps environment and app (`tecken-app`), the monthly cost budget, and the optional custom domain                   |

No subscription, tenant, client or repository ID is committed. The
bootstrap root reads the GitHub repository ID (used in the numeric OIDC
subject) from the environment at apply time:

```sh
TF_VAR_github_repository_id="$(gh api repos/ludvigalden/tecken-demo --jq .id)" \
    terraform -chdir=infra/terraform/bootstrap apply
```

State location is passed at init:

```sh
terraform init -backend-config="resource_group_name=tecken-tfstate" \
    -backend-config="storage_account_name=teckentfstate"
```

The `production` GitHub environment holds the values the deploy workflow
reads, all as variables (none is secret under OIDC): `AZURE_CLIENT_ID`,
`AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `TECKEN_RESOURCE_GROUP`,
`TECKEN_CONTAINER_APP` and `TECKEN_PUBLIC_URL` (the custom domain the live smoke targets).
The image goes to `ghcr.io/ludvigalden/tecken-demo` with the workflow's
own token; the package must be public, since the container app pulls it
without a credential, and the deploy stops before touching the app when
it is not.

## Cost posture

Idle, the hosting costs nothing but öre of storage. The subscription bills
in SEK; the figures below are from its cost analysis for 2026.

- The container app scales to zero (`min_replicas = 0`, Consumption plan)
  and returns to zero one minute after its last request
  (`cooldown_period_in_seconds = 60`; the default of five minutes lets a
  crawler keep it warm). Active time is billed per second and falls
  within the subscription's monthly free grant (180,000 vCPU-seconds and
  360,000 GiB-seconds) at demo traffic. The first request after idle waits
  for a container start.
- The image lives in the GitHub Container Registry, free for a public
  package. The Azure Container Registry it replaces (Basic, billed per day
  whether used or not) cost about 1.6 kr a day, almost all of the group's
  71.69 kr in 2026.
- The state storage account (Standard LRS) costs öre.
- A monthly budget on the resource group (`monthly_budget`, default 20 kr)
  mails the group's owners, and `budget_contact_emails`, at 50 % and
  100 % of actual spend and at 100 % of the forecast.

### Moving off the Azure Container Registry

The order matters, because the app must never point at a registry it
cannot pull from:

1. Merge the change; the deploy workflow pushes to ghcr.io. Its first
   run creates the package and stops at the public-pull check: set the
   package `tecken-demo` to public (the package's settings on GitHub) and
   re-run the workflow, which then points the app at the ghcr.io image.
2. `terraform apply` the main root: it deletes the registry and the
   `AcrPull` assignment, drops the app's registry binding, sets the
   cooldown and creates the budget.
3. `terraform apply` the bootstrap root: it deletes the `AcrPush`
   assignment.
4. Delete the `TECKEN_REGISTRY` variable from the `production`
   environment.

## Custom domain

The app is bound to `tecken.demo.ludvigalden.com`. Binding the domain
requires two DNS records:

- `CNAME tecken.demo` → the `app_fqdn` output (DNS only, no proxy)
- `TXT asuid.tecken.demo` → the `custom_domain_verification_id` output

Then apply with `-var public_hostname=tecken.demo.ludvigalden.com`. The
managed certificate issues once DNS validates, and an azapi update binds
it (`SniEnabled`); the azurerm resource alone cannot.
