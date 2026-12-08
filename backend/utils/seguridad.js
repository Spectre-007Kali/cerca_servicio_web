const crypto = require("crypto");

const RAW_KEY = process.env.DATA_ENCRYPTION_KEY || process.env.JWT_SECRET || "serof_clave_cifrado_local_2026";
const KEY = crypto.createHash("sha256").update(String(RAW_KEY)).digest();

function cifrarTexto(textoPlano) {
    const val = String(textoPlano ?? "").trim();
    if (!val) return "";
    if (val.startsWith("enc:")) return val;

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", KEY, iv);
    const encrypted = Buffer.concat([cipher.update(val, "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `enc:${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

function descifrarTexto(valor) {
    const val = String(valor ?? "").trim();
    if (!val) return "";
    if (!val.startsWith("enc:")) return val;

    try {
        const [, ivHex, tagHex, dataHex] = val.split(":");
        const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, Buffer.from(ivHex, "hex"));
        decipher.setAuthTag(Buffer.from(tagHex, "hex"));
        const decrypted = Buffer.concat([
            decipher.update(Buffer.from(dataHex, "hex")),
            decipher.final()
        ]);
        return decrypted.toString("utf8");
    } catch {
        return "";
    }
}

function limpiarTelefono10(tel) {
    return String(tel ?? "").replace(/\D/g, "");
}

function esTelefonoValido10(tel) {
    return /^\d{10}$/.test(limpiarTelefono10(tel));
}

function esPasswordSegura(pass) {
    const p = String(pass ?? "");
    return p.length >= 8 && /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(p) && /\d/.test(p);
}

module.exports = {
    cifrarTexto,
    descifrarTexto,
    limpiarTelefono10,
    esTelefonoValido10,
    esPasswordSegura
};