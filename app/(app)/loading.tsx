export default function Loading() {
  return (
    <div className="page-loading" role="status" aria-live="polite">
      <div className="row" style={{ gap: 10 }}>
        <span className="spinner" aria-hidden />
        <strong>불러오는 중…</strong>
      </div>
      <div className="skel" style={{ width: "40%", height: 28 }} />
      <div className="skel" style={{ height: 96 }} />
      <div className="skel" style={{ height: 220 }} />
    </div>
  );
}
