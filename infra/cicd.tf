################################################################################
#   GitHub Actions OIDC - deploys with no stored AWS keys. The OIDC provider  #
#   is account-wide and already exists (created by tonberry/101ai/infra), so  #
#   it is read here, never created.                                           #
################################################################################

data "aws_iam_openid_connect_provider" "github" {
  url = "https://token.actions.githubusercontent.com"
}

locals {
  repo_owner = split("/", var.github_repo)[0]
  repo_name  = split("/", var.github_repo)[1]
}

resource "aws_iam_role" "github_actions_deploy" {
  name = "ark3-github-deploy-${var.environment}"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Federated = data.aws_iam_openid_connect_provider.github.arn }
      Action    = "sts:AssumeRoleWithWebIdentity"
      Condition = {
        StringEquals = {
          "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com"
        }
        StringLike = {
          # Wildcards cover GitHub's "@<id>" suffix after renames/transfers
          # (seen on tonberry). Still main branch of this owner/repo only.
          "token.actions.githubusercontent.com:sub" = "repo:${local.repo_owner}*/${local.repo_name}*:ref:refs/heads/main"
        }
      }
    }]
  })
}

# Deploys the website only. Infrastructure is applied locally.
resource "aws_iam_role_policy" "github_actions_deploy" {
  name = "ark3-github-deploy-${var.environment}"
  role = aws_iam_role.github_actions_deploy.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "DeployWebToS3"
        Effect   = "Allow"
        Action   = ["s3:PutObject", "s3:DeleteObject", "s3:ListBucket"]
        Resource = [aws_s3_bucket.web.arn, "${aws_s3_bucket.web.arn}/*"]
      },
      {
        Sid      = "InvalidateCloudFrontCache"
        Effect   = "Allow"
        Action   = ["cloudfront:CreateInvalidation"]
        Resource = aws_cloudfront_distribution.web.arn
      },
    ]
  })
}
