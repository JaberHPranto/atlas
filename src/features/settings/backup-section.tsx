import { Download01Icon, Upload01Icon } from "@hugeicons/core-free-icons";
import { useRef } from "react";
import { vault } from "@/core/platform";
import { useImportZip } from "@/core/vault/queries";
import { Button, Icon } from "@/design";

/** "2 added, 1 kept under a new name": what an import did, in words. */
function describe(report: { added: number; renamed: number; skipped: number }) {
  const parts = [
    `${report.added} added`,
    report.renamed ? `${report.renamed} kept under a new name` : null,
    report.skipped ? `${report.skipped} already there or skipped` : null,
  ];
  return parts.filter(Boolean).join(", ");
}

/** Sync between machines and moving notes in or out as a zip. */
export function BackupSection() {
  const picker = useRef<HTMLInputElement>(null);
  const importZip = useImportZip();

  return (
    <div className="border-line bg-raised rounded-2xl border p-4">
      <p className="text-muted text-[13px] leading-relaxed">
        To use one vault on two computers, put the vault folder inside a folder
        that something already syncs (OneDrive, Dropbox, Google Drive,
        Syncthing) and pick it on each machine with{" "}
        <span className="font-medium">Change folder</span> above. Atlas keeps
        its search index outside the vault, so only your notes, boards and
        pictures sync; open notes refresh when a synced file changes.
      </p>
      <p className="text-muted mt-3 text-[13px] leading-relaxed">
        A zip works too: export on one machine, import on the other. Importing
        never overwrites; a file that differs is kept next to the old one as
        "(imported)". Zipped Markdown folders, Obsidian vaults and Notion
        exports import the same way.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <a
          className="border-line-strong text-text hover:bg-hover inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[13.5px] font-medium"
          download
          href={vault.exportUrl("")}
        >
          <Icon icon={Download01Icon} size={16} />
          Export vault as zip
        </a>
        <Button
          disabled={importZip.isPending}
          onClick={() => picker.current?.click()}
        >
          <Icon icon={Upload01Icon} size={16} />
          {importZip.isPending ? "Importing…" : "Import a zip…"}
        </Button>
        <input
          accept=".zip,application/zip"
          aria-label="Zip file to import"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) {
              importZip.mutate({ file, folder: "" });
            }
          }}
          ref={picker}
          type="file"
        />
      </div>
      {importZip.isSuccess ? (
        <p className="text-muted mt-3 text-xs" role="status">
          Imported: {describe(importZip.data)}.
        </p>
      ) : null}
      {importZip.isError ? (
        <p className="text-coral mt-3 text-xs" role="alert">
          Couldn't import that: {importZip.error.message}
        </p>
      ) : null}
    </div>
  );
}
