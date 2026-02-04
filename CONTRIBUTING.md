# Contributing to MCP HTTP Bridge

Thank you for your interest in contributing! This document provides guidelines for contributing to the project.

---

## 🤝 Code of Conduct

We are committed to providing a welcoming and inclusive environment. All contributors are expected to:

- Be respectful and considerate
- Accept constructive criticism gracefully
- Focus on what's best for the project and community
- Show empathy towards others

---

## 🐛 Reporting Bugs

Before creating a bug report:

1. **Search existing issues** to avoid duplicates
2. **Verify the bug** with the latest version
3. **Collect information**:
   - Node.js version (`node -v`)
   - Operating system
   - Steps to reproduce
   - Expected vs actual behavior
   - Error messages and logs

### Bug Report Template

```markdown
**Environment:**
- Node.js version: 
- OS: 
- Installation method: (native / Docker)

**Steps to Reproduce:**
1. 
2. 
3. 

**Expected Behavior:**


**Actual Behavior:**


**Error Messages:**
```
(paste error logs here)
```

**Additional Context:**
```

---

## 💡 Suggesting Features

Feature requests are welcome! Please:

1. **Check existing issues** for similar requests
2. **Describe the use case** clearly
3. **Explain the benefit** to users
4. **Consider alternatives** you've explored

### Feature Request Template

```markdown
**Problem Statement:**
(What problem does this solve?)

**Proposed Solution:**
(How should it work?)

**Alternatives Considered:**
(What else did you consider?)

**Use Cases:**
(Who would use this and why?)
```

---

## 🔧 Development Setup

### Prerequisites

```bash
# Node.js 18+
node -v

# Git
git --version

# Optional: Docker
docker -v
```

### Setup

```bash
# Clone repository
git clone https://github.com/namelycorp/mcp-http-bridge.git
cd mcp-http-bridge

# Install dependencies
npm install

# Copy example configuration
cp .env.example .env

# Generate API key
openssl rand -base64 32
# Add to .env: MCP_API_KEY=<generated-key>

# Start development server
npm run dev
```

### Running Tests

```bash
# Lint check
npm run lint

# Smoke test (server must be running)
npm test

# Manual testing
curl http://127.0.0.1:3333/health
curl -H "X-API-Key: your-key" http://127.0.0.1:3333/tools
```

---

## 📝 Code Guidelines

### Code Style

- **Language**: JavaScript (CommonJS)
- **Indentation**: 2 spaces
- **Quotes**: Single quotes for strings
- **Semicolons**: Required
- **Line length**: 100 characters (soft limit)

### Comments

```javascript
// Good: Explain WHY, not WHAT
// Use timeout to prevent hanging connections
const timeout = 5000;

// Bad: Redundant comment
// Set timeout to 5000
const timeout = 5000;
```

### Function Documentation

```javascript
/**
 * Execute shell command with timeout and output capture
 * 
 * @param {string} cmd - Command to execute
 * @param {object} opts - Options (cwd, timeoutMs, maxBuffer)
 * @returns {Promise<{exitCode, stdout, stderr, error}>}
 */
function runShell(cmd, opts = {}) {
  // Implementation
}
```

### Error Handling

```javascript
// Always use try-catch for async operations
try {
  const result = await someOperation();
  return result;
} catch (error) {
  logger.error('Operation failed', { error: error.message });
  throw error; // Or handle appropriately
}
```

### Security

- **Never log secrets** - use `sanitizeForLog()`
- **Validate all inputs** - especially from external sources
- **Use parameterized queries** - prevent injection
- **Fail securely** - default to most restrictive behavior

---

## 🔀 Pull Request Process

### Before Submitting

1. **Create an issue first** (for significant changes)
2. **Fork the repository**
3. **Create a feature branch** (`git checkout -b feature/amazing-feature`)
4. **Make your changes**
5. **Test thoroughly**
6. **Update documentation**
7. **Commit with clear messages**

### Commit Message Format

```
type(scope): short description

Longer description if needed.

Fixes #123
```

**Types:**
- `feat`: New feature
- `fix`: Bug fix
- `docs`: Documentation changes
- `style`: Code style changes (formatting)
- `refactor`: Code refactoring
- `test`: Test changes
- `chore`: Build process, dependencies, etc.
- `security`: Security fixes

**Examples:**
```
feat(tools): add whois_lookup tool

Implements WHOIS query functionality using system whois command.
Includes input validation and timeout handling.

Fixes #42

---

fix(auth): validate API key before processing request

Previously, empty API keys were accepted if MCP_AUTH_MODE=optional.
Now properly validates key format and presence.

Fixes #67

---

docs(readme): add n8n integration examples

Adds detailed examples for using bridge with n8n workflows.
Includes configuration steps and common patterns.
```

### Pull Request Template

```markdown
**Description**
(Clear description of changes)

**Motivation**
(Why is this change needed?)

**Changes Made**
- Item 1
- Item 2

**Testing**
(How was this tested?)

**Checklist**
- [ ] Code follows project style guidelines
- [ ] Self-reviewed the code
- [ ] Commented complex logic
- [ ] Updated documentation
- [ ] Added tests (if applicable)
- [ ] All tests pass
- [ ] No new security warnings (`npm audit`)
- [ ] Checked for breaking changes

**Related Issues**
Fixes #123
```

### Review Process

1. **Automated checks** must pass (lint, tests)
2. **Code review** by maintainers
3. **Discussion and iteration** if needed
4. **Approval and merge** by maintainer

---

## 🎯 Priority Areas

We especially welcome contributions in these areas:

### High Priority
- Security improvements and vulnerability fixes
- Performance optimizations
- Documentation improvements
- Test coverage expansion
- Docker security hardening

### Medium Priority
- New tools (with security considerations)
- CLI improvements
- Logging enhancements
- Error message clarity
- Example workflows (n8n, Make, etc.)

### Low Priority
- Code refactoring (without changing behavior)
- Comment improvements
- Minor UI/UX tweaks

---

## 🔒 Security Contributions

Security is critical. When contributing security-related changes:

1. **Review SECURITY.md** first
2. **For vulnerabilities**: Email security@namelycorp.com (don't open public issues)
3. **For hardening**: Open issues for discussion first
4. **For security features**: Clearly document security model

### Security Review Checklist

- [ ] No secrets in code or commits
- [ ] Input validation on all external data
- [ ] Output sanitization for logs
- [ ] Authentication checks on sensitive operations
- [ ] Rate limiting considerations
- [ ] CORS properly configured
- [ ] No injection vulnerabilities
- [ ] Error messages don't leak sensitive info

---

## 📚 Documentation

Good documentation is as important as good code.

### What to Document

- **API changes**: Update README.md
- **New features**: Add to CHANGELOG.md
- **Configuration**: Update .env.example
- **Security**: Update SECURITY.md if relevant
- **Breaking changes**: Highlight clearly

### Documentation Standards

- Use clear, simple language
- Include examples
- Explain WHY, not just WHAT
- Test all code examples
- Keep formatting consistent

---

## 🏷️ Versioning

We follow [Semantic Versioning](https://semver.org/):

- **MAJOR**: Breaking changes (incompatible API)
- **MINOR**: New features (backwards-compatible)
- **PATCH**: Bug fixes (backwards-compatible)

Maintainers handle version bumps and releases.

---

## 🎉 Recognition

Contributors are recognized in:

- CHANGELOG.md (for significant contributions)
- GitHub contributors page
- Special mentions in release notes (for major features)

---

## ❓ Questions?

- **General questions**: Open a GitHub issue with `[Question]` tag
- **Security questions**: security@namelycorp.com
- **Other inquiries**: contact@namelycorp.com

---

## 📜 License

By contributing, you agree that your contributions will be licensed under the MIT License.

---

**Thank you for contributing to MCP HTTP Bridge!** 🚀
