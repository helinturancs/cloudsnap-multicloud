# CloudSnap — Multi-Cloud Photo & Study Note Gallery (Azure + AWS)

CloudSnap is a lightweight, scale-to-zero multi-cloud web application built across **Microsoft Azure** and **Amazon Web Services (AWS)**. Authenticated users sign in with **Microsoft Entra ID**, upload study diagrams or photos directly to a **private AWS S3 bucket**, trigger an event-driven **AWS Lambda** processor, and view processed metadata persisted in **Azure Cosmos DB**.

---

## Architecture Diagram

```mermaid
flowchart LR
    User["Browser User"] -->|1. Entra ID Sign-In| Entra["Microsoft Entra ID"]
    User -->|2. Static SPA + GA4 Events| SWA["Azure Static Web Apps (Free)"]
    SWA -->|GA4 Custom Events| GA4["Google Analytics 4"]
    User -->|3. Bearer JWT + Upload Req| API["Azure Container Apps API (Scale-to-Zero)"]
    API -->|Validate JWKS| Entra
    API -->|Read Secrets via Managed Identity| KV["Azure Key Vault"]
    API -->|Save Pending / Read Metadata| Cosmos["Azure Cosmos DB (Free Tier)"]
    API -->|4. Presigned PUT/GET URL| User
    User -->|5. Direct Upload via Presigned PUT| S3["AWS S3 Private Bucket"]
    S3 -->|6. s3:ObjectCreated:* Event| Lambda["AWS Lambda Image Processor"]
    Lambda -->|Read Webhook HMAC Secret| SM["AWS Secrets Manager"]
    Lambda -->|7. Signed HMAC-SHA256 Webhook| API
```

---

## Multi-Cloud Component Placement & Rationale

| Component | Cloud / Service | Why Here? |
|---|---|---|
| **Web Interface** | **Azure Static Web Apps** (Free Tier) | Global HTTPS static hosting with zero idle cost, co-located in the Azure ecosystem alongside Entra ID. |
| **Authentication** | **Microsoft Entra ID** (`@azure/msal-browser` + `jose` JWKS) | Industry-standard OIDC/JWT identity provider; backend verifies `iss`, `aud`, `exp`, and signature against Entra JWKS. |
| **Backend API** | **Azure Container Apps** (Consumption, `min_replicas = 0`) | Serverless container runtime that scales to zero when idle; natively supports Managed Identity references to Azure Key Vault. |
| **Database** | **Azure Cosmos DB** (NoSQL API, Free Tier) | 1000 RU/s and 25 GB free forever; low-latency persistence partitioned by `/userId` next to the Azure API. |
| **Azure Secrets** | **Azure Key Vault** (RBAC) | Stores AWS S3 signer credentials, Cosmos DB primary key, and the cross-cloud webhook HMAC secret; accessed via User-Assigned Managed Identity. |
| **Object Storage** | **Amazon S3** (Private Bucket, Public Access Blocked) | Industry-standard durable object storage with native presigned URL support and direct S3-to-Lambda event triggers. |
| **Serverless Function** | **AWS Lambda** (`nodejs22.x`, S3 `ObjectCreated:*` trigger) | Event-driven (non-HTTP) execution on upload; inspects image binary headers (`PNG`/`JPEG`/`GIF`/`WebP`) and sends an HMAC-signed callback to Azure. |
| **AWS Secrets** | **AWS Secrets Manager** | Holds the shared HMAC-SHA256 webhook secret read by Lambda at runtime via IAM Execution Role. |
| **Analytics** | **Google Analytics 4 (`gtag.js`)** | Tracks page views plus custom events `upload_photo`, `delete_photo`, `sign_in_entra`, and `view_photo`. |
| **IaC & Remote State** | **Terraform** (`infra/aws`, `infra/azure`) | Separate cloud stacks with encrypted S3 and Azure Blob remote state backends + USD 5 budget alerts on both clouds. |
| **CI/CD** | **GitHub Actions** (`.github/workflows/`) | PRs run lint, tests, and `terraform plan`; merges to `main` deploy containers, Terraform, and SPA using **OIDC** (no static cloud keys). |

---

## Cross-Cloud Communication Flow

1. **Azure -> AWS (Presigned Object Storage):** The Azure Container Apps API fetches AWS IAM S3 signer credentials from **Azure Key Vault** via Managed Identity and generates short-lived (`300s` PUT / `900s` GET) presigned URLs for the **private AWS S3 bucket**.
2. **AWS -> Azure (Event-Driven Callback):** When a file lands under `uploads/`, **AWS S3** triggers **AWS Lambda**. Lambda reads the object, parses its dimensions and byte size, fetches the shared HMAC secret from **AWS Secrets Manager**, and posts an HMAC-SHA256 signed payload (`x-cloudsnap-signature`) to `POST /api/internal/photo-processed` on **Azure Container Apps**, which verifies the signature and updates **Azure Cosmos DB**.

---

## Resources Created Manually (and Why)

All application infrastructure is provisioned with Terraform. Only the bootstrap prerequisites that cannot exist before Terraform or CI runs are created manually once:

1. **Terraform Remote State Storage** (`scripts/bootstrap-aws.ps1`, `scripts/bootstrap-azure.ps1`):
   - AWS S3 state bucket (`cloudsnap-tfstate-*`) and Azure Storage Account container (`tfstate`) must exist prior to `terraform init`.
2. **GitHub Actions OIDC Trust**:
   - AWS IAM OIDC Identity Provider + IAM Role and Azure AD App Registration + Federated Credentials allow passwordless CI/CD authentication without static secrets.
3. **Microsoft Entra ID App Registrations (API + SPA)**:
   - Registering the `CloudSnap API` (exposing `Photos.Access` scope) and `CloudSnap SPA` (redirect URI for localhost & Static Web App URL) in Microsoft Entra ID requires tenant admin consent and cannot be safely tied to `terraform destroy`.
4. **Google Analytics 4 Property**:
   - Created in the Google Analytics console to obtain the public `G-XXXXXXXXXX` Measurement ID.
5. **GitHub Repository Variables** (non-secret identifiers listed below):
   - Configured in GitHub Settings -> Variables (`AWS_REGION`, `AWS_OIDC_ROLE_ARN`, `AWS_TFSTATE_BUCKET`, `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_TFSTATE_RG`, `AZURE_TFSTATE_SA`, `ENTRA_TENANT_ID`, `ENTRA_API_CLIENT_ID`, `ENTRA_SPA_CLIENT_ID`, `GA4_MEASUREMENT_ID`, `BUDGET_ALERT_EMAIL`).

---

## Repository Structure

```text
├── .github/workflows/
│   ├── pr-checks.yml          # PR: Typecheck, tests, build, terraform plan (AWS + Azure via OIDC)
│   └── deploy.yml             # Main: Build & push GHCR image, terraform apply, deploy SWA
├── backend/                   # Node.js + TypeScript Express API (Entra JWKS, Key Vault, Cosmos, S3)
├── lambda/image-processor/    # AWS Lambda triggered by S3 ObjectCreated events
├── frontend/                  # React + Vite + MSAL Entra ID + GA4 custom events
├── infra/
│   ├── aws/                   # S3, Lambda, Secrets Manager, IAM, $5 Budget Alert, S3 remote state
│   └── azure/                 # SWA, Container Apps, Cosmos DB, Key Vault, $5 Budget Alert, Blob state
└── scripts/                   # One-time remote state & OIDC bootstrap scripts
```

---

## How to Deploy

### 1. Local Verification & Tests
```bash
npm --prefix backend ci
npm --prefix lambda/image-processor ci
npm --prefix frontend ci

npm run lint
npm test
npm run build
```

### 2. One-Time Cloud Bootstrap
1. Run `scripts/bootstrap-aws.ps1` and `scripts/bootstrap-azure.ps1`.
2. Create Microsoft Entra ID App Registrations (API + SPA) and a Google Analytics 4 Web Stream.
3. Add the non-secret GitHub Repository Variables listed above.
4. Ensure your Azure Container Registry or `ghcr.io/<owner>/cloudsnap-backend` package visibility is public (or accessible by Azure Container Apps).

### 3. CI/CD Deployment
1. Open a Pull Request against `main` -> triggers `PR Checks & Terraform Plan`.
2. Merge to `main` -> triggers `Deploy Multi-Cloud Application` (pushes container to GHCR, applies `infra/aws` and `infra/azure` via OIDC, syncs cross-cloud URLs, deploys frontend to Azure Static Web Apps).

### 4. Tear Down When Idle (`terraform destroy`)
```bash
cd infra/azure && terraform destroy -backend-config=backend.hcl
cd ../aws && terraform destroy -backend-config=backend.hcl
```

---

## Cost Estimate & Budget Controls

Both Terraform stacks provision **USD 5.00 monthly budget alerts** (`aws_budgets_budget` and `azurerm_consumption_budget_resource_group`).

| Service | Pricing Tier | Estimated Monthly Cost |
|---|---|---|
| Azure Static Web Apps | Free Tier | \$0.00 |
| Azure Container Apps | Consumption (`min_replicas = 0`, 180k vCPU-s free/mo) | \$0.00 |
| Azure Cosmos DB | Free Tier (1000 RU/s + 25 GB free) | \$0.00 |
| Azure Key Vault | Standard (~0.03 per 10k ops) | < \$0.05 |
| Azure Log Analytics | Per-GB (minimal ingestion) | < \$0.20 |
| AWS S3 | Standard (< 1 GB demo files) | < \$0.05 |
| AWS Lambda | Free Tier (1M requests/mo) | \$0.00 |
| AWS Secrets Manager | 1 secret (\$0.40/mo pro-rated while active) | < \$0.40 |
| GitHub Container Registry & Actions | Public repo / Free tier | \$0.00 |
| **Total Estimated Monthly Cost** | | **< \$1.00 / month** (well under \$30 limit) |

### Actual Cloud Cost Screenshots
**Azure Cost Analysis (`$0.00`):**
![Actual Azure Cost Screenshot](docs/actual-cost.png)

**AWS Billing Summary (`$0.00`):**
![Actual AWS Cost Screenshot](docs/actual-cost-aws.png)

---

## Demo Video (Max 10 Minutes)

- **Video Link:** [Watch Demo Video on Google Drive](https://drive.google.com/file/d/1qOA90TFhvMSJkLXQCud8KmiEflu5ASXO/view?usp=sharing)
- **Outline:**
  1. `0:00 – 1:00` — Project idea and multi-cloud architecture diagram
  2. `1:00 – 5:00` — Live app: Entra ID sign-in, Cosmos DB gallery, private S3 upload triggering AWS Lambda, GA4 Real-Time `upload_photo` event
  3. `5:00 – 9:00` — Terraform stacks + remote state, GitHub Actions PR `plan` & merge `deploy` via OIDC, Key Vault & Secrets Manager inspection
  4. `9:00 – 10:00` — Cost dashboard breakdown and future improvements (e.g., CloudFront caching, automated thumbnail generation, Azure Front Door)

---

## Team Member Contributions

- **Helin Turan:** Multi-cloud architecture design, React + Vite frontend with Microsoft Entra ID & Google Analytics 4 integration, Node.js/Express backend API with Azure Key Vault & Cosmos DB, event-driven AWS Lambda image processor, Terraform IaC stacks with remote state & budget alerts, GitHub Actions OIDC CI/CD pipelines, deployment, and verification.
