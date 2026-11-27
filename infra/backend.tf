terraform {
  # Same state bucket as tonberry's apps (created by tonberry/101ai/infra),
  # under its own key. Nothing else is shared except the account-wide GitHub
  # OIDC provider, which cicd.tf reads with a data source.
  backend "s3" {
    bucket       = "tonberry-101ai-tfstate-396608771464"
    key          = "ark3/terraform.tfstate"
    region       = "us-east-1"
    use_lockfile = true
    encrypt      = true
  }
}
