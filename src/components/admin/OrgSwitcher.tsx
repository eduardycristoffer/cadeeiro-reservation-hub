import { useState } from "react";
import { Check, ChevronsUpDown, Loader2, Plus, Store } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { friendlyError } from "@/lib/supabase";
import { useScope } from "@/lib/scope-context";

/**
 * Loja em uso. Super admin escolhe entre as lojas (instâncias) e pode criar outra;
 * quem tem mais de uma unidade (Goiânia, Anápolis…) escolhe ver uma só ou todas.
 */
export function OrgSwitcher({ collapsed }: { collapsed: boolean }) {
  const { scope, unitId, setUnit, switchOrg, createOrg } = useScope();
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  if (!scope) return null;
  const canSwitchOrg = scope.isSuper && scope.orgs.length > 0;
  const pickable = scope.units.filter((u) => u.is_active !== false);
  const canPickUnit = scope.units.length > 1;
  const canSwitch = canSwitchOrg || canPickUnit;
  const orgName = scope.orgName || (scope.units.length === 1 ? "Minha loja" : "Rede Candeeiro");
  const oneUnit = scope.units.length === 1 ? scope.units[0] : null;
  const focused = unitId ? scope.units.find((u) => u.id === unitId) ?? null : null;
  const subtitle = oneUnit ? oneUnit.name : focused ? focused.name : scope.units.length > 1 ? "Todas as unidades" : "Sem unidades";

  async function pick(id: string) {
    if (id === scope?.orgId || busy) return;
    setBusy(true);
    try { await switchOrg(id); toast.success("Loja trocada"); } catch (e) { toast.error(friendlyError(e)); } finally { setBusy(false); }
  }
  function pickUnit(id: string | null) {
    if (id === unitId) return;
    setUnit(id);
    toast.success(id ? `Mostrando só ${scope?.units.find((u) => u.id === id)?.name ?? "a unidade"}` : "Mostrando todas as unidades");
  }
  async function create() {
    setBusy(true);
    try { await createOrg(name.trim()); toast.success("Loja criada. Agora você está nela."); setCreating(false); setName(""); }
    catch (e) { toast.error(friendlyError(e)); } finally { setBusy(false); }
  }

  const face = (
    <button type="button" disabled={!canSwitch} aria-label={canSwitch ? `Loja: ${orgName}, ${subtitle}. Trocar de loja ou unidade` : `Loja: ${orgName}`}
      className={`flex w-full items-center gap-3 rounded-xl border bg-background px-3 py-2 text-left transition-colors ${canSwitch ? "hover:bg-sidebar-accent" : "cursor-default"} ${collapsed ? "h-11 justify-center px-0" : ""}`}>
      {busy ? <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden="true" /> : <Store className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
      {!collapsed && (
        <>
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium leading-tight">{orgName}</span><span className="block truncate text-xs text-muted-foreground">{subtitle}</span></span>
          {canSwitch && <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
        </>
      )}
    </button>
  );

  const trigger = collapsed ? (
    <Tooltip><TooltipTrigger asChild>{canSwitch ? <DropdownMenuTrigger asChild>{face}</DropdownMenuTrigger> : face}</TooltipTrigger><TooltipContent side="right">{orgName} · {subtitle}</TooltipContent></Tooltip>
  ) : canSwitch ? <DropdownMenuTrigger asChild>{face}</DropdownMenuTrigger> : face;

  if (!canSwitch) return <div className="px-3">{trigger}</div>;
  return (
    <div className="px-3">
      <DropdownMenu>
        {trigger}
        <DropdownMenuContent align="start" side={collapsed ? "right" : "bottom"} className="w-64">
          {canSwitchOrg && (
            <>
              <DropdownMenuLabel>Lojas</DropdownMenuLabel>
              {scope.orgs.map((o) => (
                <DropdownMenuItem key={o.id} onSelect={() => void pick(o.id)} className="min-h-10">
                  <span className="min-w-0 flex-1 truncate">{o.name}</span>{o.id === scope.orgId && <Check className="h-4 w-4" aria-label="Loja em uso" />}
                </DropdownMenuItem>
              ))}
            </>
          )}
          {canPickUnit && (
            <>
              {canSwitchOrg && <DropdownMenuSeparator />}
              <DropdownMenuLabel>Unidades</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => pickUnit(null)} className="min-h-10">
                <span className="min-w-0 flex-1 truncate">Todas as unidades</span>{!unitId && <Check className="h-4 w-4" aria-label="Em uso" />}
              </DropdownMenuItem>
              {pickable.map((u) => (
                <DropdownMenuItem key={u.id} onSelect={() => pickUnit(u.id)} className="min-h-10">
                  <span className="min-w-0 flex-1 truncate">{u.name}</span>{u.id === unitId && <Check className="h-4 w-4" aria-label="Em uso" />}
                </DropdownMenuItem>
              ))}
            </>
          )}
          {canSwitchOrg && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setCreating(true)} className="min-h-10"><Plus className="h-4 w-4" aria-hidden="true" /> Nova loja</DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent>
          <DialogHeader><DialogTitle>Nova loja</DialogTitle><DialogDescription>Cria uma loja separada: cada loja tem as próprias unidades, equipe, clientes e relatórios.</DialogDescription></DialogHeader>
          <form onSubmit={(e) => { e.preventDefault(); if (name.trim().length >= 2) void create(); }} className="space-y-4">
            <Input aria-label="Nome da loja" placeholder="Nome da loja" autoFocus maxLength={80} className="h-12" value={name} onChange={(e) => setName(e.target.value)} />
            <DialogFooter><Button type="submit" className="h-11" disabled={busy || name.trim().length < 2}>{busy && <Loader2 className="animate-spin" />}Criar loja</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
