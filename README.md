# Estela

Aplicación web estática en español para consultar catálogos, fichas, fuentes y subtítulos mediante complementos compatibles con el protocolo Stremio.

## Publicación con GitHub Pages

1. Coloca `index.html`, `.nojekyll` y este archivo en la raíz de la rama `main`.
2. Abre **Settings → Pages**.
3. En **Build and deployment**, selecciona **Deploy from a branch**.
4. Selecciona la rama `main` y la carpeta `/ (root)`; guarda los cambios.
5. La URL prevista es https://christiancabaa.github.io/Estela-web/.

## Datos y privacidad

La biblioteca, el progreso, las preferencias y las URLs de complementos se guardan en el almacenamiento local del navegador. Las solicitudes de catálogos, metadatos, streams y subtítulos se realizan desde el navegador a los servicios de los complementos configurados. No hay backend propio ni sincronización entre dispositivos.

No incluyas contraseñas, tokens privados ni claves de API en el código. Utiliza únicamente complementos y fuentes cuyo uso estés autorizado a realizar. Estela no aloja ni incluye contenido audiovisual.

## Limitaciones

- La reproducción depende de los formatos y códecs compatibles con el navegador.
- Los complementos deben permitir solicitudes desde el navegador (CORS) y ofrecer endpoints compatibles con Stremio.
- Los datos guardados son locales a cada navegador y dispositivo.
