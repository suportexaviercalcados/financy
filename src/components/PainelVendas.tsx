// Painel de decisão no topo da tela de Vendas: resumo com comparação, vendas por dia, vendedores, canais,
// formas de pagamento e produtos. Clicar em uma barra, vendedor ou canal filtra a lista abaixo.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { rpc } from '@/lib/supabase'
import { useOrg } from '@/contexts/org'
import { brl, brlCompacto, data, mesAno, num, pct } from '@/lib/format'
import { granularidade, intervaloDaBarra, lucroBruto, periodoAnterior, ticketMedio, type ItemRanking, type PainelVendasDados } from '@/lib/vendasPainel'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Carregando, Erro, Kpi, Variacao } from '@/components/common'
import { Button } from '@/components/ui/button'
import { RankingCard } from '@/components/PainelContas'
import { cn } from '@/lib/utils'

/** Filtro que o painel aplica na lista de vendas. */
export interface FiltroVendas { de?: string; ate?: string; canal?: string; vendedor?: { id: string; nome: string; externos: string[] | null } }

const SEM_VENDEDOR = '__sem__'
const curto = (iso: string) => data(iso).slice(0, 5)
const vendas = (n: number) => `${num(n)} venda${Number(n) === 1 ? '' : 's'}`
const tt = { contentStyle: { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 } }

export function PainelVendas({ filtro, onFiltro }: { filtro: FiltroVendas; onFiltro: (f: FiltroVendas) => void }) {
  const { org, empresaIds, periodo } = useOrg()
  const [analise, setAnalise] = useState(() => localStorage.getItem('financy.painelVendas') !== '0')
  const alternar = () => { localStorage.setItem('financy.painelVendas', analise ? '0' : '1'); setAnalise(!analise) }
  const ant = periodoAnterior(periodo.inicio, periodo.fim)
  const gran = granularidade(periodo.inicio, periodo.fim)
  // chave começa com 'vendas': registrar ou cancelar venda já invalida e o painel recalcula
  const q = useQuery({
    queryKey: ['vendas', 'painel', org?.id, empresaIds, periodo], enabled: !!org,
    queryFn: () => rpc<PainelVendasDados>('fn_painel_vendas', { p_org: org!.id, p_empresas: empresaIds, p_ini: periodo.inicio, p_fim: periodo.fim,
      p_ant_ini: ant.inicio, p_ant_fim: ant.fim, p_gran: gran }),
  })
  if (q.isLoading) return <div className="mb-4"><Carregando linhas={4} /></div>
  if (q.error) return <div className="mb-4"><Erro erro={q.error} /></div>
  if (!q.data) return null
  const d = q.data, a = d.atual, b = d.anterior
  const total = Number(a.total), lucro = lucroBruto(a)
  const comparado = `vs ${curto(ant.inicio)} a ${curto(ant.fim)}`
  const rodape = (atual: number | null, anterior: number | null) => <span className="flex flex-wrap items-center gap-x-1.5"><Variacao atual={atual} anterior={anterior} />{comparado}</span>
  const serie = d.serie.map(s => {
    const i = intervaloDaBarra(s.ini, gran, periodo)
    return { ...i, total: Number(s.total), n: Number(s.n), rotulo: gran === 'month' ? mesAno(s.ini) : curto(i.de),
      titulo: gran === 'day' ? data(i.de) : `${data(i.de)} a ${data(i.ate)}` }
  })
  const barraAtiva = (s: { de: string; ate: string }) => filtro.de === s.de && filtro.ate === s.ate
  const temBarraAtiva = serie.some(barraAtiva)
  const vendedores = d.vendedores.map(v => ({ ...v, id: v.id ?? SEM_VENDEDOR, nome: v.nome ?? 'Sem vendedor no Bling' }))
  const subVenda = (i: ItemRanking) => `${vendas(i.qtd)} · ticket ${brl(Number(i.valor) / Math.max(1, Number(i.qtd)))} · ${pct(total > 0 ? Number(i.valor) / total * 100 : 0, 0)} do total`

  return (
    <div className="@container mb-5 space-y-3">
      <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-3 @5xl:grid-cols-5">
        <Kpi titulo="Faturamento" valor={brl(total)} rodape={rodape(total, Number(b.total))} />
        <Kpi titulo="Vendas" valor={num(a.n)} rodape={rodape(Number(a.n), Number(b.n))} />
        <Kpi titulo="Ticket médio" valor={brl(ticketMedio(a))} rodape={rodape(ticketMedio(a), ticketMedio(b))} />
        <Kpi titulo="Lucro bruto" valor={<span className={cn(lucro < 0 && 'text-negativo')}>{brl(lucro)}</span>}
          rodape={`Margem ${pct(total > 0 ? lucro / total * 100 : 0)} · após custo, taxas e comissões`}
          alerta={Number(a.cmv_incompleto) > 0 ? `${vendas(a.cmv_incompleto)} com item sem custo: lucro maior que o real` : undefined} />
        <Kpi titulo="Cancelamentos" valor={num(d.canceladas.n)} rodape={`${brl(d.canceladas.total)} cancelados no período`} className="@max-2xl:col-span-2" />
      </div>
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={alternar} aria-expanded={analise}>{analise ? <ChevronUp /> : <ChevronDown />}{analise ? 'Recolher análise' : 'Ver análise por dia, vendedor, canal e produto'}</Button>
      </div>

      {analise && <>
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2">
            <CardTitle>{gran === 'day' ? 'Faturamento por dia' : gran === 'week' ? 'Faturamento por semana' : 'Faturamento por mês'}</CardTitle>
            <span className="text-xs text-muted-foreground">Clique em uma barra para ver as vendas na lista</span>
          </CardHeader>
          <CardContent className="h-56">
            <ResponsiveContainer>
              <BarChart data={serie} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} strokeOpacity={0.15} />
                <XAxis dataKey="rotulo" fontSize={11} tickLine={false} axisLine={false} minTickGap={12} />
                <YAxis tickFormatter={brlCompacto} fontSize={11} width={64} tickLine={false} axisLine={false} />
                <Tooltip cursor={{ fill: 'var(--muted)', opacity: 0.5 }} {...tt} labelFormatter={(_, p) => p?.[0]?.payload?.titulo ?? ''}
                  formatter={(v, _n, p) => [`${brl(v)} em ${vendas(p?.payload?.n ?? 0)}`, 'Faturamento']} />
                <Bar dataKey="total" name="Faturamento" fill="var(--chart-1)" radius={[4, 4, 0, 0]} maxBarSize={28} cursor="pointer"
                  onClick={(x: any) => onFiltro(barraAtiva(x) ? { ...filtro, de: undefined, ate: undefined } : { ...filtro, de: x.de, ate: x.ate })}>
                  {serie.map(s => <Cell key={s.de} fillOpacity={temBarraAtiva && !barraAtiva(s) ? 0.35 : 1} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <div className="grid gap-3 @3xl:grid-cols-2">
          <RankingCard titulo="Vendedores" itens={vendedores} total={total} vazio="Sem vendas no período." sub={subVenda} ativo={filtro.vendedor?.id}
            onItem={id => { const v = vendedores.find(x => x.id === id)!; onFiltro({ ...filtro, vendedor: filtro.vendedor?.id === id ? undefined : { id, nome: v.nome, externos: id === SEM_VENDEDOR ? null : v.externos ?? [] } }) }} />
          <RankingCard titulo="Canais de venda" itens={d.canais} total={total} vazio="Sem vendas no período." sub={subVenda} ativo={filtro.canal}
            onItem={id => onFiltro({ ...filtro, canal: filtro.canal === id ? undefined : id })} />
          <RankingCard titulo="Formas de pagamento" itens={d.formas} total={total} vazio="Sem vendas no período."
            sub={i => `${num(i.qtd)} pagamento${Number(i.qtd) === 1 ? '' : 's'} · ${pct(total > 0 ? Number(i.valor) / total * 100 : 0, 0)} do total`} />
          <RankingCard titulo="Produtos mais vendidos" itens={d.produtos} total={total} vazio="Sem vendas no período."
            sub={i => `${num(i.qtd)} unidade${Number(i.qtd) === 1 ? '' : 's'} · ${pct(total > 0 ? Number(i.valor) / total * 100 : 0, 0)} do total`} />
        </div>
      </>}
    </div>
  )
}
