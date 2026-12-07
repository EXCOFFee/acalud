-- Datos mínimos para las pruebas E2E: una editorial propia, una aliada y tres juegos con stock.
-- Los usuarios (comprador, admin, encargado) los crea cada prueba por la API y los promueve por SQL.
INSERT INTO editorial_partners (name, slug, description, logo_url, is_own_brand, is_active, contact_email, wholesale_margin_pct)
VALUES
  ('Acalud Juegos', 'acalud-juegos', 'Marca propia de Acalud.', 'https://logo.test/acalud.png', true, true, 'compras@acalud.test', NULL),
  ('Editorial Aliada', 'editorial-aliada', 'Una editorial aliada para las pruebas.', 'https://logo.test/aliada.png', false, true, 'aliada@acalud.test', 35);

INSERT INTO products (name, description, price, weight_grams, length_cm, width_cm, height_cm, stock, is_active, is_own_brand, image_url, editorial_partner_id, sku, pedagogical_summary, min_age, max_age, min_players, max_players, duration_minutes)
SELECT v.nombre, v.descripcion, v.precio, 400, 25, 20, 6, 20, true, e.is_own_brand,
       'https://img.test/' || v.sku || '.png', e.id, v.sku, 'Desarrolla el razonamiento y la cooperación.', 6, 12, 2, 6, 30
FROM (VALUES
  ('Fracciones Locas', 'Un juego de cartas para practicar fracciones.', 12000, 'E2E-001', 'acalud-juegos'),
  ('Mapas Vivos', 'Exploración de mapas en equipo.', 18500, 'E2E-002', 'editorial-aliada'),
  ('Palabras al Vuelo', 'Vocabulario y ortografía jugando.', 9800, 'E2E-003', 'acalud-juegos')
) AS v(nombre, descripcion, precio, sku, slug)
JOIN editorial_partners e ON e.slug = v.slug;
