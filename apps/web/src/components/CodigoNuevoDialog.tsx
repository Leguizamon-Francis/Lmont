import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  List,
  ListItemButton,
  ListItemText,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import AddIcon from '@mui/icons-material/Add';
import type { ListaProductos, Variante, VarianteEncontrada } from '@lmont/shared';
import { api, mensajeDeError } from '../api/client';
import { buscarPorCodigo, useProducto } from '../api/catalogo';
import { ProductoFormDialog } from '../pages/productos/ProductoFormDialog';

/**
 * Se escaneó un código que no está cargado: se elige de qué prenda es (un producto que ya existe
 * o uno nuevo que se da de alta en el momento) y se le asigna el código a ese color y talle.
 */
export function CodigoNuevoDialog(props: {
  codigo: string;
  onClose: () => void;
  onAsignado: (v: VarianteEncontrada) => void;
  /** Al vender: si la prenda figura sin stock, pregunta cuántas hay para poder seguir con la venta. */
  pedirStock?: boolean;
}) {
  const [productoId, setProductoId] = useState<number | null>(null);
  const [creando, setCreando] = useState(false);
  const [sinStock, setSinStock] = useState<VarianteEncontrada | null>(null);
  const asignado = (v: VarianteEncontrada) => (props.pedirStock && v.stock <= 0 ? setSinStock(v) : props.onAsignado(v));

  if (creando) {
    return (
      <ProductoFormDialog
        onClose={() => setCreando(false)}
        onGuardado={(p) => {
          setCreando(false);
          setProductoId(p.id);
        }}
      />
    );
  }

  return (
    <Dialog open onClose={props.onClose} fullWidth maxWidth="sm">
      <DialogTitle>Código nuevo</DialogTitle>
      <DialogContent>
        <Typography sx={{ mb: 2 }}>
          El código{' '}
          <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 700 }}>
            {props.codigo}
          </Box>{' '}
          no está cargado en ninguna prenda.
        </Typography>
        {sinStock ? (
          <CargarStock variante={sinStock} onListo={props.onAsignado} />
        ) : productoId ? (
          <ElegirVariante productoId={productoId} codigo={props.codigo} onVolver={() => setProductoId(null)} onAsignado={asignado} />
        ) : (
          <ElegirProducto onElegir={setProductoId} onNuevo={() => setCreando(true)} />
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={props.onClose}>Cancelar</Button>
      </DialogActions>
    </Dialog>
  );
}

function ElegirProducto({ onElegir, onNuevo }: { onElegir: (id: number) => void; onNuevo: () => void }) {
  const [texto, setTexto] = useState('');
  const [busqueda, setBusqueda] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setBusqueda(texto.trim().length >= 2 ? texto.trim() : ''), 250);
    return () => clearTimeout(id);
  }, [texto]);
  const encontrados = useQuery({
    queryKey: ['buscar-prendas', busqueda],
    queryFn: ({ signal }) => api<ListaProductos>(`/productos?activos=1&q=${encodeURIComponent(busqueda)}`, { signal }),
    enabled: busqueda !== '',
    placeholderData: keepPreviousData,
  });

  return (
    <Stack spacing={2}>
      <Button variant="contained" startIcon={<AddIcon />} onClick={onNuevo} sx={{ alignSelf: 'flex-start' }}>
        Es un producto nuevo: cargarlo
      </Button>
      <Typography color="text.secondary">O, si el producto ya está cargado, buscalo para asignarle el código:</Typography>
      <TextField
        autoFocus
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder="Buscar por modelo, tipo o color"
        slotProps={{
          input: { startAdornment: <InputAdornment position="start"><SearchIcon /></InputAdornment> },
          htmlInput: { autoComplete: 'off', 'aria-label': 'Buscar producto' },
        }}
      />
      {encontrados.error && <Alert severity="error">{mensajeDeError(encontrados.error)}</Alert>}
      {busqueda && encontrados.data && (
        <List dense disablePadding>
          {encontrados.data.productos.length === 0 && <Typography color="text.secondary">No se encontró nada con esa búsqueda.</Typography>}
          {encontrados.data.productos.slice(0, 10).map((p) => (
            <ListItemButton key={p.id} onClick={() => onElegir(p.id)}>
              <ListItemText primary={`${p.tipo.nombre} ${p.nombre}`} secondary={`${p.cantidadVariantes} combinaciones de color y talle`} />
            </ListItemButton>
          ))}
        </List>
      )}
    </Stack>
  );
}

function ElegirVariante(props: { productoId: number; codigo: string; onVolver: () => void; onAsignado: (v: VarianteEncontrada) => void }) {
  const qc = useQueryClient();
  const { data: p, error } = useProducto(props.productoId);
  const [guardando, setGuardando] = useState<number | null>(null);
  const [falla, setFalla] = useState<string | null>(null);
  /** Prenda elegida que ya tenía otro código: se confirma antes de reemplazarlo. */
  const [reemplazar, setReemplazar] = useState<Variante | null>(null);

  const asignar = async (v: Variante) => {
    setReemplazar(null);
    setFalla(null);
    setGuardando(v.id);
    try {
      await api(`/variantes/${v.id}`, { method: 'PUT', body: { codigoBarras: props.codigo, stockMinimo: v.stockMinimo, activo: v.activo } });
      qc.invalidateQueries({ queryKey: ['producto', props.productoId] });
      qc.invalidateQueries({ queryKey: ['productos'] });
      const encontrada = await buscarPorCodigo(props.codigo);
      if (encontrada) props.onAsignado(encontrada);
    } catch (e) {
      setFalla(mensajeDeError(e));
    } finally {
      setGuardando(null);
    }
  };

  if (error) return <Alert severity="error">{mensajeDeError(error)}</Alert>;
  if (!p) return <Typography color="text.secondary">Cargando…</Typography>;
  const colores = [...new Set(p.variantes.map((v) => v.color.nombre))];

  return (
    <Stack spacing={2}>
      <Stack direction="row" sx={{ alignItems: 'baseline', justifyContent: 'space-between', gap: 1, flexWrap: 'wrap' }}>
        <Typography sx={{ fontWeight: 600 }}>
          {p.tipo.nombre} {p.nombre}: ¿qué color y talle es?
        </Typography>
        <Button size="small" onClick={props.onVolver}>
          Elegir otro producto
        </Button>
      </Stack>
      {falla && <Alert severity="error">{falla}</Alert>}
      {reemplazar && (
        <Alert
          severity="warning"
          action={
            <Stack direction="row" spacing={1}>
              <Button color="inherit" size="small" onClick={() => setReemplazar(null)}>
                No
              </Button>
              <Button color="inherit" size="small" variant="outlined" onClick={() => asignar(reemplazar)} loading={guardando === reemplazar.id}>
                Reemplazar
              </Button>
            </Stack>
          }
        >
          {reemplazar.color.nombre} {reemplazar.talle.nombre} ya tiene el código{' '}
          <Box component="span" sx={{ fontFamily: 'monospace' }}>
            {reemplazar.codigoBarras}
          </Box>
          . ¿Lo reemplazás por el que escaneaste?
        </Alert>
      )}
      {p.variantes.length === 0 && (
        <Alert severity="info">
          Este producto todavía no tiene colores y talles. Agregalos desde <RouterLink to={`/productos/${p.id}`}>la ficha del producto</RouterLink> y volvé a
          escanear.
        </Alert>
      )}
      {colores.map((color) => (
        <Box key={color}>
          <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.75 }}>
            {color}
          </Typography>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
            {p.variantes
              .filter((v) => v.color.nombre === color)
              .map((v) => (
                <Chip
                  key={v.id}
                  label={v.codigoBarras ? `${v.talle.nombre} · tiene otro código` : v.talle.nombre}
                  disabled={guardando !== null}
                  variant={reemplazar?.id === v.id ? 'filled' : 'outlined'}
                  onClick={() => (v.codigoBarras ? setReemplazar(v) : asignar(v))}
                  sx={{ minHeight: 40, fontSize: 15 }}
                />
              ))}
          </Box>
        </Box>
      ))}
      {p.variantes.some((v) => v.codigoBarras) && (
        <Typography variant="body2" color="text.secondary">
          Si elegís una que ya tiene otro código, te pregunta antes de reemplazarlo.
        </Typography>
      )}
    </Stack>
  );
}

/**
 * La prenda quedó con código pero figura sin stock (por ejemplo, un producto recién cargado):
 * se pregunta cuántas hay y se ingresan como mercadería, para poder seguir con la venta.
 */
function CargarStock({ variante, onListo }: { variante: VarianteEncontrada; onListo: (v: VarianteEncontrada) => void }) {
  const qc = useQueryClient();
  const [cantidad, setCantidad] = useState('1');
  const [guardando, setGuardando] = useState(false);
  const [falla, setFalla] = useState<string | null>(null);
  const n = Number(cantidad);
  const valida = Number.isInteger(n) && n >= 1 && n <= 10000;

  const confirmar = async () => {
    if (!valida) return;
    setFalla(null);
    setGuardando(true);
    try {
      await api('/ingresos', {
        body: {
          nota: 'Cargado al escanear en una venta',
          items: [{ varianteId: variante.id, cantidad: n, costoUnitario: variante.producto.precioCompra }],
        },
      });
      for (const k of ['producto', 'productos', 'stock', 'ingresos']) qc.invalidateQueries({ queryKey: [k] });
      onListo({ ...variante, stock: variante.stock + n });
    } catch (e) {
      setFalla(mensajeDeError(e));
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Stack spacing={2}>
      <Alert severity="success">
        Código asignado a {variante.producto.tipo.nombre} {variante.producto.nombre} · {variante.color.nombre} {variante.talle.nombre}.
      </Alert>
      <Typography>
        Esta prenda figura <b>sin stock</b>. ¿Cuántas hay en el local, contando la que estás vendiendo? Se cargan como mercadería que entró y
        seguís con la venta.
      </Typography>
      {falla && <Alert severity="error">{falla}</Alert>}
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
        <TextField
          autoFocus
          label="Cantidad"
          value={cantidad}
          onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ''))}
          onKeyDown={(e) => e.key === 'Enter' && confirmar()}
          error={!valida}
          helperText={valida ? ' ' : 'Poné cuántas hay (1 o más)'}
          slotProps={{ htmlInput: { inputMode: 'numeric' } }}
          sx={{ maxWidth: 140 }}
        />
        <Button variant="contained" onClick={confirmar} loading={guardando} disabled={!valida} sx={{ mt: 1 }}>
          Cargar y seguir
        </Button>
      </Stack>
    </Stack>
  );
}

/** Para avisar en la pantalla que un código quedó asignado. */
export const textoAsignado = (v: VarianteEncontrada) =>
  `Código ${v.codigoBarras ?? ''} asignado a ${v.producto.tipo.nombre} ${v.producto.nombre} · ${v.color.nombre} ${v.talle.nombre}`;
