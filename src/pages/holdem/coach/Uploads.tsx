import { useState } from 'react';
import { Modal } from '../../../components/ui';
import type { Upload } from '../../../holdem/historyStore';
import { CoachPage, importText, PasteModal, removeUpload, UploadZone, useCoachData } from './shared';

export default function CoachUploads() {
  const d = useCoachData();
  const [msgs, setMsgs] = useState<{ ok: boolean; text: string }[]>([]);
  const [pasteOpen, setPasteOpen] = useState(false);
  const [deleting, setDeleting] = useState<Upload | null>(null);

  const run = async (items: { name: string; text: Promise<string> | string }[]) => {
    const out: { ok: boolean; text: string }[] = [];
    let known = d.hands;
    for (const it of items) {
      const r = await importText(known, it.name, await it.text);
      out.push(r);
      known = [...known, ...r.added];
    }
    setMsgs(out);
  };

  return (
    <CoachPage tab="/holdem/coach/uploads">
      <UploadZone onFiles={(fs) => run(Array.from(fs).map((f) => ({ name: f.name, text: f.text() })))} onPaste={() => setPasteOpen(true)} />
      {msgs.map((m, i) => (
        <div key={i} className={`callout ${m.ok ? 'good' : 'bad'}`} style={{ marginTop: 8 }}>
          {m.text}
        </div>
      ))}

      {d.uploads.length > 0 && (
        <div className="panel" style={{ marginTop: 16 }}>
          <table className="data">
            <tbody>
              {d.uploads.map((u) => (
                <tr key={u.id}>
                  <td>{u.name}</td>
                  <td className="num">{u.hands.length} hands</td>
                  <td className="num muted">{new Date(u.added).toLocaleDateString()}</td>
                  <td className="num">
                    <button className="btn danger small" onClick={() => setDeleting(u)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {pasteOpen && (
        <PasteModal
          onClose={() => setPasteOpen(false)}
          onImport={(t) => {
            setPasteOpen(false);
            void run([{ name: 'Pasted hands', text: t }]);
          }}
        />
      )}
      {deleting && (
        <Modal
          narrow
          title={`Delete ${deleting.name}?`}
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button className="btn" onClick={() => setDeleting(null)} autoFocus>
                Cancel
              </button>
              <button
                className="btn danger solid"
                onClick={async () => {
                  await removeUpload(deleting.id);
                  setDeleting(null);
                  setMsgs([]);
                }}
              >
                Delete
              </button>
            </>
          }
        >
          <p>{deleting.hands.length} hands will be removed.</p>
        </Modal>
      )}
    </CoachPage>
  );
}
