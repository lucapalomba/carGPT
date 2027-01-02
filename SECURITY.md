# Security Policy

## Supported Versions

Currently supported versions with security updates:

| Version | Supported          |
| ------- | ------------------ |
| 2.6.x   | :white_check_mark: |
| < 2.6   | :x:                |

## Reporting a Vulnerability

If you discover a security vulnerability in CarGPT, please follow these steps:

### 1. **Do Not** Open a Public Issue

Security vulnerabilities should not be disclosed publicly until they have been addressed.

### 2. Report Privately

Please report security vulnerabilities by:
- Opening a GitHub Security Advisory in this repository
- Or emailing the maintainers directly (if contact info is available)

### 3. Include Details

When reporting, please include:
- Description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if you have one)

### 4. Response Timeline

- **Initial Response**: Within 48 hours
- **Status Update**: Within 7 days
- **Fix Timeline**: Depends on severity
  - Critical: Within 7 days
  - High: Within 14 days
  - Medium: Within 30 days
  - Low: Next regular release

## Security Considerations

### Known Security Aspects

#### 1. AI Models (Ollama, local or Cloud)
- **✅ Local models**: when `OLLAMA_MODEL` and the decision models run locally, prompts and images stay on your machine
- **⚠️ Cloud models**: the default base model `gpt-oss:120b-cloud` sends prompts to Ollama Cloud (`ollama signin` required); use local models for fully offline/private operation
- **⚠️ Note**: Ensure Ollama is configured to only accept local connections unless you intend to expose it

#### 2. Session Management
- Sessions are identified by the client-supplied `X-Session-Id` header (UUID persisted by the web client) and stored in memory (not persistent)
- Sessions expire after 1 hour of inactivity
- No sensitive user data stored
- No server-side session secret is required

#### 3. Input Validation
- User input is validated with Zod schemas and sanitized before processing
- Catalog queries use read-only SQLite with parameterized filters; user conversations are not persisted in a database
- XSS protection through proper escaping; JSON bodies are capped at 100kb

#### 4. Dependencies
- Regular `npm audit` checks recommended
- Keep dependencies updated
- No critical or high advisories as of the last dependency refresh (see `CHANGELOG.md`); the remaining moderate findings are dev-tooling only and blocked on upstream releases — run `npm audit` before each release

### Best Practices for Deployment

#### Development
```bash
# Use example environment
cp apps/server/.env.example apps/server/.env
```

#### Production
```bash
# Sessions are identified by the client-generated X-Session-Id header; there is
# no server-side session secret to configure. Keep ALLOWED_ORIGINS restricted
# to your frontend origin and use environment variables rather than a .env file.
export ALLOWED_ORIGINS="https://your-domain.example"
export NODE_ENV=production
```

#### Network Security

**Development** (default):
```javascript
// Ollama on localhost only
OLLAMA_URL=http://localhost:11434
```

**Production** (if deploying publicly):
- Use HTTPS (add TLS/SSL)
- Implement rate limiting
- Add authentication if needed
- Configure CORS appropriately
- Use a reverse proxy (nginx, Caddy)

#### Recommended: Reverse Proxy Setup

```nginx
# nginx example
server {
    listen 443 ssl http2;
    server_name cargpt.example.com;
    
    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;
    
    location / {
        proxy_pass http://localhost:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

### Potential Security Risks

#### Low Risk
- **Session hijacking**: Sessions are short-lived (1 hour) and memory-only
- **DoS via large inputs**: Request body size is capped at 100kb and input length is validated
- **Memory exhaustion**: Conversations and progress snapshots are capped by session cleanup

#### Mitigations Implemented
- ✅ Input validation with Zod
- ✅ Session expiration
- ✅ No persistent storage of user conversation data
- ✅ Local AI processing when using local models (Cloud models are optional)
- ✅ CORS configured with an explicit origin allowlist
- ✅ Rate limiting per IP and an Ollama request queue
- ✅ Request size limits (100kb JSON body)
- ✅ Security headers and Content Security Policy via `helmet`
- ✅ No authentication required (public tool)

#### Not Yet Implemented
- ⚠️ HTTPS enforcement (terminate TLS at a reverse proxy)
- ⚠️ Authentication/authorization for private deployments

## Security Updates

Security updates will be released as patch versions (e.g., 2.6.3).

Subscribe to releases to be notified of security updates.

## Disclosure Policy

- Vulnerabilities will be disclosed publicly after a fix is released
- Credit will be given to reporters (unless they prefer to remain anonymous)
- A security advisory will be published with details and mitigation steps

## Additional Resources

- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [Node.js Security Best Practices](https://nodejs.org/en/docs/guides/security/)
- [Express Security Best Practices](https://expressjs.com/en/advanced/best-practice-security.html)

---

**Note**: CarGPT is designed as a local development tool. For production deployments, additional security hardening is recommended.
