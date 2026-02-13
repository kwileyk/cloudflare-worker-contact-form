# cloudflare-worker-contact-form

Based on code found in a github repository belonging to philipmutua.xyz at https://github.com/pmutua/contact-form-cloudflare-worker -- Note that the referenced repository says it was released under a "MIT License" but provided no license file to reference.  I assume that the correct MIT license can be found here: [MIT License](https://opensource.org/licenses/MIT)

Significantly simplified to only send email to one desired target (set as a variable in cloudflare, and not exposed in the code), added HTML entity filtering, added google recaptcha support (based on Gemini-generated code in worker.js) and a few other small features.

## 🏗️ Architecture

```
┌─────────────────┐    ┌──────────────────┐    ┌─────────────────┐
│   Frontend      │    │  Cloudflare      │    │   Mailtrap      │
│   Application   │───▶│  Worker API      │───▶│   Email API     │
│                 │    │                  │    │                 │
└─────────────────┘    └──────────────────┘    └─────────────────┘
                              │
                              ▼
                       ┌──────────────────┐
                       │  Cloudflare KV   │
                       │  Rate Limiting   │
                       └──────────────────┘
```

## 🚦 API Specification

### **Endpoint**
```
POST https://your-worker.domain.workers.dev/
```

### **Headers**
```http
Content-Type: application/json
X-API-Key: your-secret-api-key
```

### **Request Body**
```json
{
  "name": "John Doe",
  "email": "john@example.com",
  "phone": "+1234567890",
  "subject": "Web Development Project",
  "message": "I need a website for my business...",
}
```

### **Response Codes**

| Code | Status | Description |
|------|---------|-------------|
| `200` | ✅ Success | Form submitted successfully |
| `400` | ❌ Bad Request | Validation errors |
| `401` | 🔒 Unauthorized | Invalid API key |
| `405` | 🚫 Method Not Allowed | Only POST requests allowed |
| `429` | ⏳ Too Many Requests | Rate limit exceeded |
| `500` | 💥 Server Error | Internal server error |

### **Success Response**
```json
{
  "success": true,
  "message": "Form submitted successfully and confirmation email sent!"
}
```

### **Error Response**
```json
{
  "error": "Validation failed",
  "message": "Please correct the following errors:",
  "errors": [
    "Please provide a valid email address",
    "Message must be at least 10 characters long"
  ]
}
```

### **Rate Limit Response**
```json
{
  "error": "Rate limit exceeded",
  "message": "Too many requests. Please try again in 12 minutes.",
  "retryAfter": 12
}
```

## ⚙️ Configuration

### **Environment Variables**

Create these in your Cloudflare Workers environment:

```bash
# Required
API_KEY=your-secret-api-key-here
MAILTRAP_TOKEN=your-mailtrap-api-token
RECAPTCHA_SECRET=your-secret-for-google-recaptcha
FROM_EMAIL="your-email@domain.com"

# Optional
SUBJECT_PREFIX="Contact Form - "  # Can be set to "none" to explicitly declare no prefix in the subject line
FROM_NAME=`${originDomain} Contact Form`   # Seems more useful than "Your Name" but you do you.
RATE_LIMIT_MAX_REQUESTS=5   # Maximum # of requests per RATE_LIMIT_WINDOW
RATE_LIMIT_WINDOW=900000    # 15 minutes in milliseconds
```

### **KV Namespace Setup**

1. **Create KV Namespace:**
   ```bash
   wrangler kv:namespace create "RATE_LIMIT_KV"
   ```

2. **Add to wrangler.toml:**
```toml
name = "cloudflare-worker"
main = "index.js"                  # Tell CF where to point the domain, if this is the only thing you're running in the worker
compatibility_date = "2026-02-12"  # Change to the current date if you change the code

# lets you optionally set variables in CF as non-secret variables that won't reset every time you deploy code changes
keep_vars = true                   

[[kv_namespaces]]
binding = "RATE_LIMIT_KV"
id = "your-kv-namespace-id"
```

### **CORS Configuration**

Update allowed origins in the code to include the domain name of the website where you'll be hosting the contact form.
```javascript
const allowedOrigins = [
  'http://localhost:4200'
  'http://127.0.0.1:8787'
];
```
## Installation & Deployment

### **Prerequisites**
- Cloudflare account
- Wrangler CLI installed
- Mailtrap account for email sending

### **Step 1: Clone & Install**
```bash
git clone <your-repo>
cd contact-form-worker
npm install -g @cloudflare/wrangler
```

### **Step 2: Configure Environment**
```bash
# Set environment variables
wrangler secret put API_KEY
wrangler secret put MAILTRAP_TOKEN  
wrangler secret put RECAPTCHA_SECRET  
wrangler secret put FROM_EMAIL
```

### **Step 3: Create KV Namespace**
```bash
wrangler kv:namespace create "RATE_LIMIT_KV"
```

### **Step 4: Deploy**
```bash
wrangler publish
```
## 💻 Frontend Integration

### **HTML additions**

Based on https://developers.google.com/recaptcha/docs/v3
```
 <script src="https://www.google.com/recaptcha/api.js"></script>

 <script>
   function onSubmit(token) {
     document.getElementById("demo-form").submit();
   }
 </script>

<button class="g-recaptcha" 
        data-sitekey="reCAPTCHA_site_key" 
        data-callback='onSubmit' 
        data-action='submit'>Submit</button>

```

### **JavaScript Example**
```javascript
async function submitContactForm(formData) {
  try {
    const response = await fetch('https://your-worker.domain.workers.dev/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': 'your-api-key-here'
      },
      body: JSON.stringify(formData)
    });
    
    const result = await response.json();
    
    if (response.ok) {
      showSuccess(result.message);
    } else {
      showError(result.errors || [result.error]);
    }
  } catch (error) {
    showError(['Network error. Please try again.']);
  }
}
```
A better example can be found in [sample_contact_form.html](https://github.com/kwileyk/cloudflare-worker/blob/main/sample_contact_form.html), which features google recaptcha and some basic form field validation.

## 📊 Rate Limiting Details

### **Configuration**
- **Window**: 15 minutes (900,000ms)
- **Limit**: 5 requests per IP address
- **Storage**: Cloudflare KV with automatic TTL cleanup
- **Headers**: Standard rate limit headers included

### **Rate Limit Headers**
```http
X-RateLimit-Limit: 5
X-RateLimit-Remaining: 3
X-RateLimit-Reset: 2026-01-15T10:30:00Z
Retry-After: 720
```

### **IP Detection Priority**
1. `CF-Connecting-IP` (Cloudflare's real IP)
2. `X-Forwarded-For` (Proxy forwarded IP)
3. `"unknown"` (Fallback for edge cases)

### **API Key Management**
- Use strong, randomly generated keys
- Rotate keys regularly
- Store securely in Cloudflare secrets
- Never expose in client-side code

### **CORS Configuration**
- Whitelist only necessary domains
- Avoid wildcards in production
- Include localhost for development
- Regular security audits

### **Input Sanitization**
- Validate all inputs server-side
- Escape HTML entities in emails
- Trim whitespace consistently

## 📈 Scaling Considerations

### **Current Limits**
- **Requests**: 100,000+ per day on free tier
- **Rate Limiting**: 5 requests per 15 minutes per IP
- **KV Operations**: 1,000+ reads/writes per second
- **Email Volume**: Depends on Mailtrap plan

