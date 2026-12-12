variable "prefix" {
  description = "Name prefix; every Azure resource name derives from it."
  type        = string
  default     = "tecken"
}

# The first revision's image. Deployments replace it (the deploy workflow
# updates the container app by digest), and Terraform ignores the change.
variable "image" {
  description = "Container image for the first revision."
  type        = string
  default     = "mcr.microsoft.com/k8se/quickstart:latest"
}

# Empty until the custom domain's DNS records exist; the domain resources
# stay at count zero while it is empty, so provisioning never waits on DNS.
variable "public_hostname" {
  description = "Custom domain served by the container app."
  type        = string
  default     = ""
}

# In the subscription's billing currency, SEK. Idle, the group costs
# nothing but öre of storage; real visits fall within the Container Apps
# free grant. The registry this replaces cost about 1.6 kr a day.
variable "monthly_budget" {
  description = "Monthly cost budget for the application resource group, in the billing currency (SEK)."
  type        = number
  default     = 20
}

variable "budget_contact_emails" {
  description = "Addresses mailed by the budget alerts, besides the resource group's owners."
  type        = list(string)
  default     = []
}
