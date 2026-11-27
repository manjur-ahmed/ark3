variable "aws_region" {
  default = "us-east-1"
}

variable "environment" {
  default = "prod"
}

variable "domain" {
  default = "ark3.io"
}

variable "github_repo" {
  description = "owner/repo allowed to deploy via OIDC (main branch only)"
  default     = "manjur-ahmed/ark3"
}

# Only the website (holding page) is deployed so far. The gateway and control
# API are not: they need KMS envelope encryption for customer credentials,
# which the API refuses to run without in production (see TODO.md).
