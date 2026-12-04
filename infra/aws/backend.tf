terraform {
  # Remote state stored in an encrypted AWS S3 bucket (bootstrapped once).
  # Supply bucket, key, region, and use_lockfile via -backend-config=backend.hcl
  backend "s3" {}
}
