const crypto = require("crypto");

const ES_PRODUCCION = process.env.NODE_ENV === "production";
const RAW_KEY = String(
    process.env.DATA_ENCRYPTION_KEY ||
        process.env.JWT_SECRET ||
        (!ES_PRODUCCION ? "serof_clave_cifrado_local_2026" : "")
).trim();

if (!RAW_KEY) {
    throw new Error("Falta definir DATA_ENCRYPTION_KEY en las variables de entorno.");
}

const KEY = crypto.createHash("sha256").update(RAW_KEY).digest();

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
        const partes = val.split(":");
        if (partes.length !== 4) return "";

        const [, ivHex, tagHex, dataHex] = partes;
        const iv = Buffer.from(ivHex, "hex");
        const tag = Buffer.from(tagHex, "hex");
        if (iv.length !== 12 || tag.length !== 16) return "";

        const decipher = crypto.createDecipheriv("aes-256-gcm", KEY, iv);
        decipher.setAuthTag(tag);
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
    const digitos = String(tel ?? "").replace(/\D/g, "");
    if (digitos.length === 12 && digitos.startsWith("52")) {
        return digitos.slice(2);
    }
    if (digitos.length === 13 && digitos.startsWith("521")) {
        return digitos.slice(3);
    }
    return digitos;
}

function esTelefonoValido10(tel) {
    return /^\d{10}$/.test(limpiarTelefono10(tel));
}

function esPasswordSegura(pass) {
    const p = String(pass ?? "");
    return p.length >= 8 && p.length <= 128 && /[A-Za-zÁÉÍÓÚáéíóúÑñ]/.test(p) && /\d/.test(p);
}

function calcularDistanciaKm(lat1, lon1, lat2, lon2) {
    const toRad = (deg) => (Number(deg) * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

module.exports = {
    cifrarTexto,
    descifrarTexto,
    limpiarTelefono10,
    esTelefonoValido10,
    esPasswordSegura,
    calcularDistanciaKm
};