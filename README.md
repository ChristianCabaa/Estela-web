# Estela

Estela es una aplicación web en español para descubrir contenido, consultar fichas y reproducir fuentes compatibles desde una interfaz unificada.

## Compatibilidad de fuentes

Estela está diseñada para trabajar con dos ecosistemas:

- **Addons Stremio:** integración con el protocolo Stremio para catálogos, metadatos, streams y subtítulos.
- **Scrapers Nuvio:** integración inicial para leer manifiestos de repositorios Nuvio y administrar proveedores. La ejecución aislada de scrapers y la incorporación de sus streams al reproductor siguen pendientes.

La primera fase incorpora el administrador de repositorios y proveedores Nuvio. Todavía no ejecuta scrapers ni incorpora sus streams al reproductor; esa parte requiere un runtime aislado. El objetivo inicial contempla Nuvio Latam+, Nuvio K-dramas Latino y Nuvio Repack Latam. No se fija una lista de addons o proveedores en este README: las fuentes se gestionarán desde la aplicación.

## Publicación con GitHub Pages

1. Coloca `index.html`, `.nojekyll` y este archivo en la raíz de la rama `main`.
2. Abre **Settings → Pages**.
3. En **Build and deployment**, selecciona **Deploy from a branch**.
4. Selecciona la rama `main` y la carpeta `/ (root)`; guarda los cambios.
5. La URL prevista es https://christiancabaa.github.io/Estela-web/.

## Datos y privacidad

La biblioteca, el progreso y las preferencias se guardan localmente en el navegador. Las solicitudes a addons y proveedores se realizan a los servicios correspondientes. La integración Nuvio deberá ejecutar código de proveedores en un entorno aislado; no se debe ejecutar código remoto no confiable directamente en el contexto principal de la página.

No incluyas contraseñas, tokens privados ni claves de API en el código. Utiliza únicamente complementos y fuentes cuyo uso estés autorizado a realizar. Estela no aloja ni incluye contenido audiovisual.

## Limitaciones

- La reproducción depende de los formatos y códecs compatibles con el navegador.
- Los addons Stremio deben permitir solicitudes desde el navegador (CORS) y ofrecer endpoints compatibles.
- La compatibilidad con scrapers Nuvio dependerá del runtime aislado y de las APIs que cada proveedor utilice.
- Los datos guardados son locales a cada navegador y dispositivo.
