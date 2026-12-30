# Mi plantilla NBA

Último partido real de cada jugador de mi plantilla, con datos de ESPN.

- `index.html`: la página. Al abrirla muestra los datos guardados en `data.json` y enseguida los actualiza en directo desde ESPN. Con la página abierta se refresca cada 10 minutos, y también tiene un botón **Refrescar**.
- `roster.json`: la plantilla (nombre, id de ESPN, posición, edad, media, etiquetas). Edítalo para fichajes o cambios de media.
- `espn.js`: descarga y procesa los datos de ESPN (lo usan la página y el script).
- `sync.js`: `node sync.js` regenera `data.json`. Una GitHub Action lo ejecuta cada día a las 7:00.

El id de ESPN de un jugador es el número de la URL de su ficha: espn.com/nba/player/_/id/**4278073**/...

## Pequeñas minas

Pestaña con exteriores suplentes o jóvenes (hasta 30 años) que tiran bien de 3, defienden fuera y van a más: candidatos baratos que pueden subir de media en la próxima actualización de 2K. Cada uno lleva cuatro notas de 0 a 100 (TIRO, DEF, RACHA y NOTA global) calculadas con las estadísticas de ESPN.

- `minas.json`: `vigilados` es la lista de ids de ESPN que quieres seguir siempre (salen marcados aunque no cumplan los filtros); en `ratings2k` puedes apuntar la media 2K que conozcas de un jugador (`{"4898010": 72}`). Los de 74 o más desaparecen de la lista. Las medias de tu plantilla (`roster.json`) se tienen en cuenta solas.

