output "name_servers" {
  description = "Set these as the custom nameservers for ark3.io at GoDaddy"
  value       = aws_route53_zone.main.name_servers
}

output "web_bucket_name" {
  value = aws_s3_bucket.web.bucket
}

output "cloudfront_distribution_id" {
  value = aws_cloudfront_distribution.web.id
}

output "cloudfront_domain" {
  value = aws_cloudfront_distribution.web.domain_name
}

output "github_actions_role_arn" {
  value = aws_iam_role.github_actions_deploy.arn
}
