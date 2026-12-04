# CloudSnap – Adım Adım Kurulum Rehberi (Türkçe)

Sıra önemlidir. Tahmini süre: 2–3 saat.

## 0. Araçları kur (bir kez)
- Terraform >= 1.7, Azure CLI (`az`), AWS CLI (`aws`), GitHub CLI (`gh`), Docker (opsiyonel)
- `winget install Hashicorp.Terraform Microsoft.AzureCLI Amazon.AWSCLI GitHub.cli`

## 1. Hesaplar ve bütçe uyarıları (HER ŞEYDEN ÖNCE)
1. Azure: Azure for Students veya Free account. Cost Management > Budgets > 5 USD uyarısı.
2. AWS: Free tier hesap. Billing > Budgets > 5 USD uyarısı (Terraform da ayrıca oluşturur).
3. Google Analytics 4: analytics.google.com > Property > Web stream > Measurement ID (`G-XXXX`).

## 2. Entra ID uygulama kayıtları (elle, README'de gerekçeli)
1. **API app**: Entra admin center > App registrations > New. Expose an API > Application ID URI `api://<client-id>` > scope `Photos.Access`. Manifest'te `accessTokenAcceptedVersion: 2`.
2. **SPA app**: New registration > Platform: Single-page application > Redirect URI: `http://localhost:5173` (deploy sonrası Static Web App URL'ini de ekle). API permissions > `Photos.Access` ekle.
3. Not al: Tenant ID, API client ID, SPA client ID.

## 3. Bootstrap (remote state + OIDC)
```powershell
az login
aws configure
.\scripts\bootstrap-azure.ps1 -GitHubOwner <kullanici> -GitHubRepo <repo> -StorageAccountName <benzersiz-ad>
.\scripts\bootstrap-aws.ps1 -GitHubOwner <kullanici> -GitHubRepo <repo> -TfStateBucketName <benzersiz-bucket>
```
Çıktıdaki değerleri bir sonraki adımda kullan.

## 4. GitHub repo ve değişkenler
```powershell
gh repo create cloudsnap-multicloud --public --source . --push
```
Settings > Secrets and variables > Actions > **Variables**:
`AWS_REGION, AWS_OIDC_ROLE_ARN, AWS_TFSTATE_BUCKET, AZURE_CLIENT_ID, AZURE_TENANT_ID, AZURE_SUBSCRIPTION_ID, AZURE_TFSTATE_RG, AZURE_TFSTATE_SA, ENTRA_TENANT_ID, ENTRA_API_CLIENT_ID, ENTRA_SPA_CLIENT_ID, GA4_MEASUREMENT_ID, BUDGET_ALERT_EMAIL`
(Hiçbiri gizli değildir; gizli anahtar GİRME.)
GHCR paketini (cloudsnap-backend) ilk push'tan sonra **public** yap.

## 5. Pipeline'ı göster (videoda)
1. Yeni branch aç, küçük değişiklik yap, PR aç → `PR Checks & Terraform Plan` çalışır.
2. Merge et → `Deploy Multi-Cloud Application` çalışır.
3. İlk deploy'da AWS webhook URL'i placeholder'dır; workflow Azure çıktısıyla otomatik düzeltir.

## 6. Uygulamayı doğrula
Static Web App URL'ini aç > Entra ile giriş > fotoğraf yükle > rozet `pending` → `processed` olur (Lambda tetiklendi) > GA4 > Realtime'da `upload_photo`.

## 7. Teslim
- Maliyet ekran görüntüsü: `docs/actual-cost.png`
- Video linkini ve üye katkılarını README'ye yaz.
- Kayıttan sonra: `terraform destroy` (önce Azure, sonra AWS).
