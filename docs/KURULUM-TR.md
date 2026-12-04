# CloudSnap – Adım Adım Kurulum ve Canlıya Alma Rehberi (Türkçe)

Bu rehber, projenin sıfırdan bulutlara (Azure + AWS) kurulması, GitHub Actions OIDC ile otomatikleştirilmesi, canlı test edilmesi ve video çekimi sonrası temizlenmesi için gereken **tüm adımları sırasıyla** anlatır.

> **Önemli:** Adımları sırayla uygulayın. Tahmini toplam süre: **2 – 3 saat**.

---

## Bölüm 0: Bilgisayara Gerekli Araçların Kurulması

Windows PowerShell'i (Yönetici / normal kullanıcı fark etmez) açın ve aşağıdaki araçları kurun:

```powershell
winget install Hashicorp.Terraform
winget install Microsoft.AzureCLI
winget install Amazon.AWSCLI
winget install GitHub.cli
```

Kurulum bittikten sonra **PowerShell penceresini kapatıp yeniden açın** ve hepsinin sorunsuz çalıştığını doğrulayın:

```powershell
git --version
node -v
terraform -v
az version
aws --version
gh --version
```

*(Opsiyonel: Yerelde Docker imajı denemek isterseniz Docker Desktop kurabilirsiniz; ancak GitHub Actions imajı bulutta kendisi derleyip `ghcr.io`'ya yüklediği için şart değildir.)*

---

## Bölüm 1: Bulut Hesapları ve 5 USD Bütçe Uyarıları (İlk Adım)

Ödev yönergesine göre hiçbir kaynak oluşturmadan önce her hesapta bütçe uyarısı açılmalıdır. (Terraform kodlarımız da ayrıca 5 USD uyarıları oluşturur; ancak önden hesap bazında da açmanız güvencedir.)

### 1.1. Microsoft Azure Bütçe Uyarısı
1. [Azure Portal](https://portal.azure.com) üzerinden **Azure for Students** veya **Free Tier** hesabınızla giriş yapın.
2. Üst arama çubuğuna **Cost Management + Billing** yazıp girin -> sol menüden **Cost Management** -> **Budgets** -> **+ Add** butonuna tıklayın.
3. İsim verin (ör. `cloudsnap-account-budget`), **Reset period**: `Monthly`, **Budget amount**: `5` (USD).
4. **Next** diyerek uyarı koşuluna `%80` ve `%100` (Actual) için kendi e-posta adresinizi ekleyin ve **Create** deyin.

### 1.2. Amazon Web Services (AWS) Bütçe Uyarısı
1. [AWS Console](https://console.aws.amazon.com) üzerinden giriş yapın.
2. Sağ üstten hesap adınıza tıklayıp **Billing and Cost Management** -> sol menüden **Budgets** -> **Create budget** seçin.
3. **Customize (advanced)** veya **Use a template** -> **Monthly cost budget** seçip tutarı `5.00` USD yapın, e-posta adresinizi girip kaydedin.
4. *(Not: AWS CLI kullanımı için Root hesap yerine IAM üzerinden `AdministratorAccess` yetkili bir IAM kullanıcısı oluşturup Access Key almanız önerilir.)*

---

## Bölüm 2: Google Analytics 4 (GA4) Kurulumu

1. [Google Analytics](https://analytics.google.com) sayfasına girin.
2. Sol alttan **Admin (Yönetici)** -> **Create** -> **Property (Mülk)** oluşturun (ör. `CloudSnap Gallery`).
3. İşletme bilgilerini geçtikten sonra **Data collection** aşamasında **Web** platformunu seçin.
4. **Website URL** alanına şimdilik geçici olarak `https://cloudsnap-temp.azurestaticapps.net` yazabilirsiniz (deploy bitince gerçek Static Web App URL'i ile güncellersiniz). Stream name: `CloudSnap Web`.
5. Açılan ekranda sağ üstte görünen **`G-XXXXXXXXXX`** biçimindeki **Measurement ID** değerini bir yere not alın.

---

## Bölüm 3: Microsoft Entra ID Uygulama Kayıtları (API + SPA)

Kullanıcıların Microsoft hesabıyla giriş yapabilmesi ve backend API'nin token doğrulaması yapabilmesi için Entra ID üzerinde **2 adet App Registration** oluşturulur:

### 3.1. Backend API Uygulaması (`CloudSnap-API`)
1. [Microsoft Entra Admin Center](https://entra.microsoft.com) (veya Azure Portal -> **Microsoft Entra ID**) sayfasını açın.
2. Sol menüden **Identity** -> **Applications** -> **App registrations** -> **+ New registration** tıklayın.
3. **Name:** `CloudSnap-API`
4. **Supported account types:** `Accounts in this organizational directory only (Single tenant)` (sadece kendi kiracınızdaki kullanıcılar için; farklı Microsoft hesaplarıyla da test edecekseniz `Accounts in any organizational directory... and personal Microsoft accounts` seçebilirsiniz).
5. **Register** deyin.
6. Açılan **Overview** sayfasından şu iki ID'yi not alın:
   - **Application (client) ID** -> bu sizin `ENTRA_API_CLIENT_ID` değerinizdir.
   - **Directory (tenant) ID** -> bu sizin `ENTRA_TENANT_ID` değerinizdir.
7. Sol menüden **Expose an API** bölümüne girin:
   - **Application ID URI** yanındaki **Add**'e tıklayın; varsayılan `api://<ENTRA_API_CLIENT_ID>` değerini **Save** diyerek kaydedin.
   - **+ Add a scope** butonuna tıklayın:
     - **Scope name:** `Photos.Access`
     - **Who can consent?:** `Admins and users`
     - **Admin consent display name:** `Access CloudSnap Photos`
     - **Admin consent description:** `Allows the app to manage photos on behalf of the signed-in user`
     - **State:** `Enabled` -> **Add scope**.
8. Sol menüden **Manifest** bölümüne girin:
   - `"requestedAccessTokenVersion"` (veya `"accessTokenAcceptedVersion"`) alanının **`2`** olduğundan emin olun (değilse `2` yapıp **Save** deyin). *Bu adım JWT imzasının Entra ID v2.0 JWKS ile doğrulanması için kritik önemdedir.*

### 3.2. Frontend SPA Uygulaması (`CloudSnap-SPA`)
1. Tekrar **App registrations** -> **+ New registration** tıklayın.
2. **Name:** `CloudSnap-SPA`
3. **Supported account types:** Az önce seçtiğinizle aynı olsun.
4. **Redirect URI:**
   - Platform olarak **`Single-page application (SPA)`** seçin.
   - Adres olarak `http://localhost:5173` yazın -> **Register**.
5. Açılan **Overview** sayfasından **Application (client) ID** değerini not alın -> bu sizin `ENTRA_SPA_CLIENT_ID` değerinizdir.
6. Sol menüden **API permissions** -> **+ Add a permission** -> **My APIs** sekmesi -> **`CloudSnap-API`** seçin -> **Delegated permissions** -> **`Photos.Access`** kutucuğunu işaretleyip **Add permissions** deyin. (Aynı ekranda **Grant admin consent** butonu aktifse tıklayıp onaylayın.)

> **Önemli Hatırlatma:** Bölüm 6'da Azure Static Web Apps canlıya alındığında elde edeceğiniz `https://<uygulama-adi>.azurestaticapps.net` adresini de **`CloudSnap-SPA` -> Authentication -> Single-page application -> Redirect URIs** listesine eklemeniz gerekir!

---

## Bölüm 4: CLI Oturumları ve Bootstrap Script'leri (Remote State + OIDC)

Terraform'un state dosyalarını bulutta saklaması (remote state) ve GitHub Actions'ın şifresiz (OIDC) bağlanabilmesi için tek seferlik hazırlık script'lerini çalıştıracağız.

Proje klasörüne geçin:
```powershell
cd "C:\Users\helin\OneDrive\Masaüstü\cloudsnap-multicloud"
```

### 4.1. Azure Oturumu ve Bootstrap
1. Azure CLI ile giriş yapın:
   ```powershell
   az login
   az account show --output table
   ```
   *(Birden fazla aboneliğiniz varsa `az account set --subscription "<SUBSCRIPTION_ID>"` ile doğru olanı seçin.)*

2. Azure Storage Account adı **sadece küçük harf ve rakamlardan** oluşmalı, 3-24 karakter uzunluğunda ve **dünyada benzersiz** olmalıdır (ör. `cloudsnaptfstatehelin01`). GitHub kullanıcı adınız ve repo adınızla script'i çalıştırın:
   ```powershell
   .\scripts\bootstrap-azure.ps1 `
     -GitHubOwner "<GITHUB_KULLANICI_ADINIZ>" `
     -GitHubRepo "cloudsnap-multicloud" `
     -StorageAccountName "<BENZERSIZ_STORAGE_ADI>"
   ```
   Script bittiğinde ekrana yazdıracağı `AZURE_SUBSCRIPTION_ID`, `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_TFSTATE_RG`, `AZURE_TFSTATE_SA` değerlerini not alın.

### 4.2. AWS Oturumu ve Bootstrap
1. AWS CLI ile giriş yapın (`eu-central-1` Frankfurt bölgesi önerilir):
   ```powershell
   aws configure
   # AWS Access Key ID: <IAM_KEY>
   # AWS Secret Access Key: <IAM_SECRET>
   # Default region name: eu-central-1
   # Default output format: json
   ```

2. S3 bucket adı **küçük harf, rakam ve tire** içerebilir ve **dünyada benzersiz** olmalıdır (ör. `cloudsnap-tfstate-helin-01`):
   ```powershell
   .\scripts\bootstrap-aws.ps1 `
     -GitHubOwner "<GITHUB_KULLANICI_ADINIZ>" `
     -GitHubRepo "cloudsnap-multicloud" `
     -TfStateBucketName "<BENZERSIZ_BUCKET_ADI>" `
     -Region "eu-central-1"
   ```
   Script bittiğinde ekrana yazdıracağı `AWS_REGION`, `AWS_TFSTATE_BUCKET`, `AWS_OIDC_ROLE_ARN` değerlerini not alın.

---

## Bölüm 5: GitHub Deposu ve Repository Variables Ayarları

### 5.1. Depoyu Oluşturup Push Etme
```powershell
gh auth login
gh repo create cloudsnap-multicloud --public --source . --push
```
*(Hocayla özel paylaşacaksanız `--public` yerine `--private` yapıp Settings -> Collaborators üzerinden hocayı ekleyebilirsiniz. Ancak `public` repo'da GHCR ve Actions sınırsız ücretsizdir.)*

### 5.2. GitHub Repository Variables Ekleme
GitHub deponuzda **Settings -> Secrets and variables -> Actions -> Variables** sekmesine geçin (**Secrets** sekmesine değil, **Variables** sekmesine! Çünkü burada hiçbir parola/gizli anahtar yok, hepsi OIDC/konfigürasyon kimliğidir).

**New repository variable** diyerek şu **13 değişkeni** tek tek ekleyin:

| Variable Adı | Nereden Alınır? |
|---|---|
| `AWS_REGION` | `eu-central-1` |
| `AWS_OIDC_ROLE_ARN` | `bootstrap-aws.ps1` çıktısı (`arn:aws:iam::...:role/cloudsnap-github-oidc-role`) |
| `AWS_TFSTATE_BUCKET` | `bootstrap-aws.ps1` için verdiğiniz bucket adı |
| `AZURE_CLIENT_ID` | `bootstrap-azure.ps1` çıktısı |
| `AZURE_TENANT_ID` | `bootstrap-azure.ps1` çıktısı |
| `AZURE_SUBSCRIPTION_ID` | `bootstrap-azure.ps1` çıktısı |
| `AZURE_TFSTATE_RG` | `cloudsnap-tfstate-rg` (veya script çıktısı) |
| `AZURE_TFSTATE_SA` | `bootstrap-azure.ps1` için verdiğiniz storage account adı |
| `ENTRA_TENANT_ID` | Bölüm 3.1'de not aldığınız Entra Tenant ID |
| `ENTRA_API_CLIENT_ID` | Bölüm 3.1'de not aldığınız `CloudSnap-API` Client ID |
| `ENTRA_SPA_CLIENT_ID` | Bölüm 3.2'de not aldığınız `CloudSnap-SPA` Client ID |
| `GA4_MEASUREMENT_ID` | Bölüm 2'de aldığınız `G-XXXXXXXXXX` |
| `BUDGET_ALERT_EMAIL` | Bütçe uyarılarının gideceği e-posta adresiniz |

---

## Bölüm 6: CI/CD Pipeline'ı Çalıştırma ve Canlıya Alma

### 6.1. İlk Deploy ve GHCR Paket Görünürlüğü
`main` dalına ilk push yaptığınızda `.github/workflows/deploy.yml` otomatik tetiklenir:
1. GitHub deponuzdaki **Actions** sekmesinden `Deploy Multi-Cloud Application` çalışmasını izleyin.
2. `build-and-test` işi backend Docker imajını `ghcr.io/<kullanici>/cloudsnap-backend` adresine yükler.
3. **Önemli:** GitHub'da sağ üst profil resminiz -> **Your profile** -> **Packages** -> `cloudsnap-backend` paketine girin -> **Package settings** -> **Danger Zone -> Change visibility -> Public** yapın. *(Aksi halde Azure Container Apps ilk oluşturmada `ghcr.io` imajını çekerken yetki hatası alabilir. Paket public olsa bile içinde hiçbir gizli bilgi yoktur; tüm secret'lar Azure Key Vault'ta durur.)*
4. Eğer ilk seferde `deploy-infrastructure` Container App imajı çekemediği için hata verdiyse, paketi Public yaptıktan sonra Actions sayfasından **Re-run failed jobs** diyerek devam ettirin.

### 6.2. Static Web App URL'ini Entra ID'ye Ekleme
`deploy-infrastructure` işi bittiğinde `deploy-frontend` çalışır ve siteniz canlıya çıkar.
1. Azure Portal -> `cloudsnap-prod-rg` Resource Group -> Static Web App (`cloudsnap-web-prod`) içine girip **URL**'i kopyalayın (ör. `https://happy-ocean-12345.azurestaticapps.net`).
2. **Entra Admin Center** -> `CloudSnap-SPA` -> **Authentication** -> **Single-page application** -> **Add URI** diyerek bu `https://...azurestaticapps.net` adresini ekleyin ve **Save** deyin.
3. Aynı URL'i isterseniz Google Analytics 4 Web Stream ayarında da güncelleyin.

### 6.3. Demo Videosu İçin PR (`plan`) + Merge (`deploy`) Akışı
Videoda pipeline'ın hem PR hem Merge aşamasını göstermek için:
```powershell
git checkout -b docs/team-update
# Örneğin README.md içine kendi adınızı/katkınızı yazın
git add README.md
git commit -m "docs: add team contribution details"
git push -u origin docs/team-update
```
1. GitHub'da **Compare & pull request** diyerek `main` dalına bir PR açın.
2. `PR Checks & Terraform Plan` workflow'unun çalışıp lint, test, `terraform plan` (AWS + Azure) çıktılarını üretmesini videoda gösterin.
3. **Merge pull request** butonuna tıklayın -> `Deploy Multi-Cloud Application` workflow'unun otomatik tetiklendiğini gösterin.

---

## Bölüm 7: Canlı Uygulamayı Doğrulama ve Teslim

1. **Uygulama Testi:** Static Web App URL'ini açın -> `Sign in with Microsoft Entra ID` ile giriş yapın -> bir PNG veya JPEG görsel yükleyin -> kart üzerinde durumun birkaç saniye içinde **`PENDING`** -> **`PROCESSED`** olarak değiştiğini ve `genişlik x yükseklik` + `Lambda Req` bilgisinin geldiğini görün.
2. **GA4 Doğrulaması:** Google Analytics -> **Reports -> Realtime** ekranını açın ve `upload_photo` özel event'inin düştüğünü doğrulayın.
3. **Maliyet Ekran Görüntüsü:** Azure Cost Management ve AWS Billing sayfalarından güncel maliyet ekran görüntüsü alıp repoda `docs/actual-cost.png` olarak kaydedin.
4. **README Güncellemesi:** `README.md` içindeki `[Add YouTube Unlisted ...]` alanına en fazla 10 dakikalık demo video linkinizi ve üye katkılarınızı ekleyip commit + push yapın.

---

## Bölüm 8: İşiniz Bitince Kaynakları Silme (`terraform destroy`)

Kullanmadığınız zamanlarda ve video kaydınız tamamen bittikten sonra maliyet birikmemesi için kaynakları silin:

1. Yerel bilgisayarınızda `infra/azure/backend.hcl` ve `infra/aws/backend.hcl` dosyalarını `.example` dosyalarından kopyalayıp kendi bucket/storage adlarınızla doldurun (`.gitignore` bu dosyaları repoya göndermez).
2. **Önce Azure, sonra AWS** olacak şekilde destroy çalıştırın:

```powershell
# 1. Azure kaynaklarını sil
cd infra\azure
terraform init -backend-config="backend.hcl"
terraform destroy

# 2. AWS kaynaklarını sil
cd ..\aws
terraform init -backend-config="backend.hcl"
terraform destroy
```

---

## Sık Karşılaşılan Durumlar ve Çözümleri

- **`Cosmos DB Free Tier already exists in subscription` hatası:** Her Azure aboneliğinde yalnızca 1 adet Free Tier Cosmos DB hesabına izin verilir. Aboneliğinizde zaten varsa `infra/azure/variables.tf` içindeki `enable_cosmos_free_tier` varsayılanını `false` yapın (veya `TF_VAR_enable_cosmos_free_tier=false` verin).
- **Entra ID `401 Unauthorized` / `Invalid audience` hatası:** `CloudSnap-API` App Registration -> **Manifest** içinde access token versiyonunun `2` olduğundan ve `VITE_ENTRA_API_SCOPE` değerinin `api://<ENTRA_API_CLIENT_ID>/Photos.Access` ile birebir aynı olduğundan emin olun.
- **S3 yüklemesinde CORS hatası:** `infra/aws` içindeki ikinci `terraform apply` adımı Static Web App URL'ini S3 CORS listesine ekler. İlk kurulumda bu adımın başarıyla tamamlandığından emin olun.
- **Key Vault isim çakışması (destroy sonrası tekrar kurulumda):** Azure stack'inde `purge_protection_enabled = false` ve `purge_soft_delete_on_destroy = true` ayarlıdır; ayrıca `random_id` kullanıldığı için her kurulumda benzersiz isim üretilir.
