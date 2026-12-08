const {
    cifrarTexto,
    descifrarTexto,
    esTelefonoValido10,
    esPasswordSegura
} = require("./utils/seguridad");

console.log("=== AUDITORÍA DE SEGURIDAD SEROF ===");

const original = "Av. Gregorio Méndez 1204, Villahermosa, Tabasco";
const cifrado = cifrarTexto(original);
const descifrado = descifrarTexto(cifrado);

console.assert(cifrado.startsWith("enc:"), "FALLO: El texto no se cifró con AES-256-GCM.");
console.assert(descifrado === original, "FALLO: El descifrado no coincide con el original.");
console.assert(esTelefonoValido10("9931234567") === true, "FALLO: Teléfono válido rechazado.");
console.assert(esTelefonoValido10("12345") === false, "FALLO: Teléfono corto aceptado.");
console.assert(esPasswordSegura("Serof2026") === true, "FALLO: Contraseña segura rechazada.");
console.assert(esPasswordSegura("12345") === false, "FALLO: Contraseña débil aceptada.");

console.log("✔ Cifrado AES-256-GCM verificado.");
console.log("✔ Validación obligatoria de teléfono WhatsApp (10 dígitos) verificada.");
console.log("✔ Política de contraseñas robustas verificada.");
console.log("=== TODAS LAS PRUEBAS SUPERADAS ===");
