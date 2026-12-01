// Painel de decisão no topo de Contas a pagar / a receber: totais, vencimentos por semana, caixa x a pagar,
// maiores contatos e categorias. Clicar em um bloco filtra a lista abaixo.
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { rpc } from '@/lib/supabase'
import { useOrg } from '@/contexts/org'
import { brl, data, hoje, pct, somaDias } from '@/lib/format'
import { caixaApos, cobertura, type PainelContasDados } from '@/lib/contasPainel'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Carregando, Erro, Kpi } from '@/components/common'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type Filtro = Record<string, string>
const contas = (n: number) => `${n} conta${Number(n) === 1 ? '' : 's'}`
const curto = (iso: string) => data(iso).slice(0, 5)
const LIMPA_DATAS = { de: '', ate: '' }

export function PainelContas({ tipo, filtros, onFiltro }: { tipo: 'pagar' | 'receber'; filtros: URLSearchParams; onFiltro: (f: Filtro) => void }) {
  const { org, empresaIds, periodo } = useOrg()
  const pagar = tipo === 'pagar'
  // quem usa a tela só para dar baixa pode recolher a análise; a escolha fica guardada no navegador
  const [analise, setAnalise] = useState(() => localStorage.getItem('financy.painelContas') !== '0')
  const alternar = () => { localStorage.setItem('financy.painelContas', analise ? '0' : '1'); setAnalise(!analise) }
  // chave começa com 'titulos': toda baixa, edição ou exclusão já invalida e o painel recalcula
  const q = useQuery({
    queryKey: ['titulos', 'painel', org?.id, tipo, empresaIds, periodo], enabled: !!org,
    queryFn: () => rpc<PainelContasDados>('fn_painel_contas', { p_org: org!.id, p_empresas: empresaIds, p_tipo: tipo, p_ini: periodo.inicio, p_fim: periodo.fim, p_hoje: hoje() }),
  })
  if (q.isLoading) return <div className="mb-4"><Carregando linhas={4} /></div>
  if (q.error) return <div className="mb-4"><Erro erro={q.error} /></div>
  if (!q.data) return null
  const d = q.data
  const caixa = d.caixa == null ? null : Number(d.caixa)
  const apos = caixa == null ? null : caixaApos(caixa, d.vencido.valor, d.semanas)
  const cob = caixa == null ? null : cobertura(caixa, d.vencido.valor, d.semanas)
  const max = Math.max(1, Number(d.vencido.valor), ...d.semanas.map(s => Number(s.valor)))
  const colunas = [
    { chave: 'atrasado', rotulo: 'Atrasado', atrasado: true, valor: Number(d.vencido.valor), qtd: d.vencido.qtd, apos: apos?.atrasado,
      filtro: { status: 'vencidas', ...LIMPA_DATAS }, ativo: filtros.get('status') === 'vencidas' },
    ...d.semanas.map((s, i) => ({ chave: s.ini, rotulo: i === 0 ? 'Esta semana' : `${curto(s.ini)} a ${curto(s.fim)}`, atrasado: false, valor: Number(s.valor), qtd: s.qtd,
      apos: apos?.semanas[i], filtro: { status: 'abertas', de: s.ini, ate: s.fim }, ativo: filtros.get('de') === s.ini && filtros.get('ate') === s.fim })),
  ]
  const fim7 = somaDias(hoje(), 6)

  return (
    <div className="@container mb-5 space-y-3">
      <div className={cn('grid grid-cols-2 gap-3', pagar ? '@2xl:grid-cols-3 @5xl:grid-cols-5' : '@4xl:grid-cols-4')}>
        <Kpi titulo="Em aberto" valor={brl(d.aberto.valor)} rodape={contas(d.aberto.qtd)} onClick={() => onFiltro({ status: 'abertas', periodo: 'todos', ...LIMPA_DATAS })} />
        <Kpi titulo={pagar ? 'Vencido' : 'Em atraso'} valor={<span className={cn(Number(d.vencido.valor) > 0 && 'text-negativo')}>{brl(d.vencido.valor)}</span>}
          rodape={`${contas(d.vencido.qtd)} · ${pct(d.aberto.valor > 0 ? d.vencido.valor / d.aberto.valor * 100 : 0, 0)} do em aberto`} onClick={() => onFiltro({ status: 'vencidas', ...LIMPA_DATAS })} />
        <Kpi titulo="Vence em 7 dias" valor={brl(d.sete_dias.valor)} rodape={`${contas(d.sete_dias.qtd)} · hoje: ${brl(d.hoje.valor)}`}
          onClick={() => onFiltro({ status: 'abertas', de: hoje(), ate: fim7 })} />
        <Kpi titulo={pagar ? 'Pago no período' : 'Recebido no período'} valor={brl(d.pago.valor)}
          rodape={`${d.pago.qtd} ${pagar ? 'pagamento' : 'recebimento'}${Number(d.pago.qtd) === 1 ? '' : 's'} · ${curto(periodo.inicio)} a ${curto(periodo.fim)}`} />
        {cob && <Kpi titulo="Saldo em caixa hoje" valor={<span className={cn(caixa! < 0 && 'text-negativo')}>{brl(caixa)}</span>}
          rodape={cob.ok ? cob.texto : undefined} alerta={cob.ok ? undefined : cob.texto} className="@max-2xl:col-span-2" />}
      </div>
      <div className="flex justify-end">
        <Button variant="ghost" size="sm" onClick={alternar} aria-expanded={analise}>{analise ? <ChevronUp /> : <ChevronDown />}{analise ? 'Recolher análise' : `Ver análise por semana, ${pagar ? 'fornecedor' : 'cliente'} e categoria`}</Button>
      </div>

      {analise && <><Card>
        <CardHeader className="flex flex-row flex-wrap items-baseline justify-between gap-2">
          <CardTitle>{pagar ? 'A pagar por semana' : 'A receber por semana'}</CardTitle>
          {Number(d.depois.qtd) > 0 && d.semanas.length > 0 &&
            <span className="text-xs text-muted-foreground">Depois de {data(d.semanas[d.semanas.length - 1].fim)}: <b className="text-foreground tabular">{brl(d.depois.valor)}</b> em {contas(d.depois.qtd)}</span>}
        </CardHeader>
        <CardContent>
          <div className="flex gap-1 overflow-x-auto pb-1">
            {colunas.map(c => (
              <button key={c.chave} type="button" onClick={() => onFiltro(c.ativo ? { status: 'abertas', ...LIMPA_DATAS } : c.filtro)} aria-pressed={c.ativo}
                title={`${c.rotulo}: ${brl(c.valor)} em ${contas(c.qtd)}. Clique para ver na lista.`}
                className={cn('flex min-w-24 flex-1 cursor-pointer flex-col gap-1 rounded-lg px-1.5 py-2 text-center outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring',
                  c.ativo && 'bg-muted ring-1 ring-border', c.atrasado && 'mr-2')}>
                <span className={cn('text-xs font-semibold tabular whitespace-nowrap', !c.valor && 'text-muted-foreground')}>{brl(c.valor)}</span>
                <span className="flex h-20 items-end justify-center border-b">
                  <span className={cn('w-7 rounded-t', c.atrasado ? 'bg-negativo' : 'bg-primary')} style={{ height: c.valor > 0 ? `max(2px, ${(c.valor / max) * 100}%)` : 0 }} />
                </span>
                <span className="text-xs font-medium whitespace-nowrap">{c.rotulo}</span>
                <span className="text-[11px] text-muted-foreground">{contas(c.qtd)}</span>
                {c.apos != null && <span className={cn('mt-1 border-t pt-1.5 text-[11px] tabular whitespace-nowrap', c.apos < 0 ? 'font-semibold text-negativo' : 'text-muted-foreground')}>{brl(c.apos)}</span>}
              </button>
            ))}
          </div>
          {apos && <p className="mt-2 text-xs text-muted-foreground">Última linha: quanto sobra do saldo em caixa de hoje ({brl(caixa)}) depois de pagar o atrasado e cada semana, em sequência. Não conta entradas futuras; para isso, veja o Fluxo de caixa.</p>}
        </CardContent>
      </Card>

      <div className="grid gap-3 @3xl:grid-cols-2">
        <RankingCard titulo={pagar ? 'Maiores fornecedores em aberto' : 'Maiores clientes em aberto'} itens={d.contatos.map(c => c.id ? c : { ...c, nome: pagar ? 'Sem fornecedor informado' : 'Sem cliente informado' })} total={Number(d.aberto.valor)}
          ativo={filtros.get('contato')} onItem={id => onFiltro({ contato: filtros.get('contato') === id ? '' : id, status: 'abertas', periodo: 'todos', ...LIMPA_DATAS })} />
        <RankingCard titulo="Em aberto por categoria" itens={d.categorias} total={Number(d.aberto.valor)}
          ativo={filtros.get('categoria')} onItem={id => onFiltro({ categoria: filtros.get('categoria') === id ? '' : id, status: 'abertas', periodo: 'todos', ...LIMPA_DATAS })} />
      </div></>}
    </div>
  )
}

/** Lista ordenada por valor; a barra separa a parte vencida (vermelha), quando houver. Também usada no painel de Vendas. */
export function RankingCard<T extends { id: string | null; nome: string; valor: number; vencido?: number; qtd: number }>({ titulo, itens, total, ativo, onItem, vazio = 'Nada em aberto.',
  sub = i => `${contas(i.qtd)} · ${pct(total > 0 ? Number(i.valor) / total * 100 : 0, 0)} do total` }: {
  titulo: string; itens: T[]; total: number; ativo?: string | null; onItem?: (id: string) => void; vazio?: string; sub?: (i: T) => string
}) {
  const max = Math.max(1, ...itens.map(i => Number(i.valor)))
  return (
    <Card>
      <CardHeader><CardTitle>{titulo}</CardTitle></CardHeader>
      <CardContent className="space-y-0.5">
        {!itens.length ? <p className="text-sm text-muted-foreground">{vazio}</p> : itens.slice(0, 5).map((i, n) => {
          const valor = Number(i.valor), vencido = Number(i.vencido ?? 0), clicavel = !!i.id && !!onItem
          return (
            <button key={i.id ?? `sem-${n}`} type="button" disabled={!clicavel} onClick={() => clicavel && onItem!(i.id!)} aria-pressed={clicavel && ativo === i.id}
              title={clicavel ? 'Clique para ver na lista' : undefined}
              className={cn('block w-full rounded-lg px-2 py-1.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                clicavel && 'cursor-pointer hover:bg-muted/50', clicavel && ativo === i.id && 'bg-muted ring-1 ring-border')}>
              <span className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">{i.nome}</span>
                <span className="font-semibold tabular whitespace-nowrap">{brl(valor)}</span>
              </span>
              <span className="mt-1 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted">
                {vencido > 0 && <span className="h-full rounded-full bg-negativo" style={{ width: `${(vencido / max) * 100}%` }} />}
                {valor - vencido > 0 && <span className="h-full rounded-full bg-primary" style={{ width: `${((valor - vencido) / max) * 100}%` }} />}
              </span>
              <span className="mt-1 flex justify-between gap-3 text-[11px] text-muted-foreground">
                <span>{sub(i)}</span>
                {vencido > 0 && <span className="text-negativo tabular">{brl(vencido)} vencido</span>}
              </span>
            </button>
          )
        })}
      </CardContent>
    </Card>
  )
}
