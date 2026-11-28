import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { AlertDialog, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

/**
 * Aviso antes de marcar a chegada do cliente.
 * Marcar "chegou" por engano é fácil (o botão fica colado no card da reserva), então o aviso aparece
 * por padrão. Quem não quer mais vê-lo marca "Não mostrar este aviso novamente" (vale só para essa pessoa;
 * dá para ligar de novo em Perfil).
 */
export function ConfirmArrivalDialog({ open, summary, busy, onConfirm, onClose }: {
  open: boolean;
  /** Ex.: "Murilo Faria · 20:00 · 5 pessoas" — ajuda a conferir que é a reserva certa. */
  summary?: string | undefined;
  busy?: boolean | undefined;
  /** `dontShowAgain` = a pessoa marcou "Não mostrar este aviso novamente". */
  onConfirm: (dontShowAgain: boolean) => void;
  onClose: () => void;
}) {
  const [dontShow, setDontShow] = useState(false);
  useEffect(() => { if (!open) setDontShow(false); }, [open]);
  return (
    <AlertDialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>O cliente chegou agora?</AlertDialogTitle>
          <AlertDialogDescription>
            Marque a chegada somente quando o cliente realmente chegar ao restaurante para esta reserva.
            Se ele ainda não chegou, toque em Voltar.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {summary ? <p className="rounded-xl bg-surface px-3 py-2 text-sm font-medium">{summary}</p> : null}
        <div className="flex items-center gap-2.5">
          <Checkbox id="arrival-dont-show" className="h-5 w-5" checked={dontShow} disabled={busy} onCheckedChange={(v) => setDontShow(v === true)} />
          <Label htmlFor="arrival-dont-show" className="cursor-pointer text-sm font-normal text-muted-foreground">Não mostrar este aviso novamente</Label>
        </div>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11" disabled={busy} onClick={onClose}>Voltar</Button>
          <Button className="h-11" disabled={busy} onClick={() => onConfirm(dontShow)}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Registrando" /> : "Sim, o cliente chegou"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
