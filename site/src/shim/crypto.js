// bcryptjs imports Node's crypto module as a fallback for random bytes.
// Workers have Web Crypto, so this stand-in replaces that import at build time.
export default {
  randomBytes(len) {
    const bytes = new Uint8Array(len);
    crypto.getRandomValues(bytes);
    return bytes;
  },
};
