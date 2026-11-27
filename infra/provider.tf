terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
  required_version = ">= 1.8.0"
}

# us-east-1, same as tonberry's apps: CloudFront certificates must live here,
# so one region keeps everything under the default provider.
provider "aws" {
  region = var.aws_region

  # Every resource is tagged, so Cost Explorer can split this product's spend
  # from tonberry's apps in the same account.
  default_tags {
    tags = {
      Project     = "ark3"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}
