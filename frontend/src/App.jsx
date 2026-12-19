import { Html5Qrcode } from 'html5-qrcode'; 
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { BrowserRouter as Router, Routes, useNavigate, Route, Link, useLocation, Navigate } from 'react-router-dom';
import InspectionHub from './pages/InspectionHub';
import InspectionZone from './pages/InspectionZone';
import InspectionHistory from './pages/InspectionHistory';
import './App.css';
import Mission from './mission/Mission';

// 🌟 自動切換測試與正式環境的 API 網址
//   - 上線(Vercel build):用 Render
//   - 本地 npm run dev:預設 127.0.0.1:8000;但如果想淨係改 UI 唔起後端,
//     可以喺 frontend/.env.local 設 VITE_API_BASE=https://letech-pro.onrender.com
//     咁 local dev 就會用 production 真數據(只睇 UI 效果好方便)
const API_BASE_URL =
  import.meta.env.VITE_API_BASE ||
  (import.meta.env.DEV ? "http://127.0.0.1:8000" : "https://letech-pro.onrender.com");

// 🔒 共用 hook — 偵測係咪手機(< 640px)。用嚟收埋管理員/admin 用嘅 controls,
// 防止用手機嘅員工誤撳資料庫上傳、刪除任務之類嘅嘢。
function useIsMobile(breakpoint = 640) {
  const [isMobile, setIsMobile] = useState(typeof window !== 'undefined' && window.innerWidth < breakpoint);
  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < breakpoint);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [breakpoint]);
  return isMobile;
}

// 🌟 升級版 Sidebar (支援手機側滑選單)
function Sidebar() {
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);

  const menuItems = [
    { path: '/', icon: '🏠', label: '首頁' },
    { path: '/mission', icon: '🎯', label: 'Mission 任務管理' },
    { path: '/inspection', icon: '🕵️‍♂️', label: '3PL 貨品檢測' },
    { path: '/yummy', icon: '🍔', label: 'Yummy 3PL' },
    { path: '/anymall', icon: '🛍️', label: 'Anymall 3PL' },
    { path: '/hellobear', icon: '🐻', label: 'Hello Bear 3PL' },
    { path: '/homey', icon: '🏠', label: 'Homey 3PL' },
    { path: '/label-search', icon: '🖨️', label: '標籤搜尋打印' },
    { path: '/label-repack', icon: '✏️', label: '自助 Repack' },
  ];

  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname]);

  return (
    <>
      <div className="mobile-header">
        <div className="mobile-logo">📦 Letech<span className="logo-dot">.</span></div>
        <button className="hamburger-btn" onClick={() => setIsOpen(!isOpen)}>
          {isOpen ? '✕' : '☰'}
        </button>
      </div>
      {isOpen && <div className="sidebar-overlay" onClick={() => setIsOpen(false)}></div>}
      <div className={`sidebar ${isOpen ? 'open' : ''}`}>
        <div className="sidebar-logo desktop-only">📦 Letech<span className="logo-dot">.</span></div>
        <div className="sidebar-menu">
          <div className="menu-header">主選單 MAIN MENU</div>
          {menuItems.map((item) => (
            <Link key={item.path} to={item.path} className={`menu-item ${location.pathname === item.path ? 'active' : ''}`}>
              <span className="menu-icon">{item.icon}</span> {item.label}
            </Link>
          ))}
        </div>
      </div>
    </>
  );
}

// ================= 共用：4 個 3PL 系統 (Yummy / Anymall / Hello Bear / Homey) =================
const THREE_PL_CONFIGS = {
  yummy: {
    title: '🍔 Yummy 3PL 系統',
    subtitle: '上傳 HKTVmall Yummy Delivery Note 進行解析與列印',
    endpoint: '/api/yummy/upload',
    accent: '#3b82f6',
    uploader: { title: '⚙️ 3PL 主資料庫' },
    useFontCss: false,
    showDate: true,
    showLabelType: false,
    highlight: 'none',
    emptyStatus: 'empty',
    emptyText: () => '無資料',
    emptyBadgeStyle: { display: 'inline-block', padding: '6px 12px', background: '#fef2f2', color: '#dc2626', borderRadius: '6px', fontWeight: 'bold', fontSize: '13px', border: '1px solid #fecaca' },
    printBtnStyle: { background: '#eff6ff', color: '#2563eb', border: '1px solid #bfdbfe', padding: '6px 16px', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' },
    actionHeader: '操作',
  },
  anymall: {
    title: '🛍️ Anymall 3PL 系統',
    subtitle: '上傳 Anymall Delivery Note (PDF) 進行極速解析',
    endpoint: '/api/anymall/upload',
    accent: '#10b981',
    uploader: null,
    useFontCss: false,
    showDate: false,
    showLabelType: false,
    highlight: 'none',
    emptyStatus: 'no_print',
    emptyText: () => '無需打印',
    emptyBadgeStyle: { display: 'inline-block', padding: '6px 12px', background: '#f8fafc', color: '#94a3b8', borderRadius: '6px', fontWeight: 'bold', fontSize: '13px', whiteSpace: 'nowrap', border: '1px solid #e2e8f0' },
    printBtnStyle: { background: '#ecfdf5', color: '#059669', border: '1px solid #a7f3d0', padding: '6px 16px', borderRadius: '6px', whiteSpace: 'nowrap', fontWeight: 'bold', fontSize: '13px', cursor: 'pointer' },
    actionHeader: '操作狀態',
  },
  hellobear: {
    title: '🐻 Hello Bear 3PL 系統',
    subtitle: '上傳 Hello Bear Delivery Note (PDF) 進行極速解析',
    endpoint: '/api/hellobear/upload',
    accent: '#8b5cf6',
    uploader: { title: '⚙️ 3PL & 標籤主資料庫' },
    useFontCss: true,  // 🌟 Repack label 商品名要 embed 思源宋體先 render 到中文
    showDate: false,
    showLabelType: false,
    highlight: 'hellobear',
    emptyStatus: 'no_print',
    emptyText: () => '無需打印',
    emptyBadgeStyle: { display: 'inline-block', padding: '6px 12px', background: '#f8fafc', color: '#94a3b8', borderRadius: '6px', fontWeight: 'bold', fontSize: '13px', border: '1px solid #e2e8f0' },
    printBtnStyle: { background: '#ccfbf1', color: '#0f766e', border: '1px solid #99f6e4', padding: '6px 16px', whiteSpace: 'nowrap', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' },
    actionHeader: '操作狀態',
  },
  homey: {
    title: '🏠 Homey 3PL 系統',
    subtitle: '上傳 Homey Delivery Note (PDF) 進行極速解析 (支援蟲蟲、食品、Repack 標籤)',
    endpoint: '/api/homey/upload',
    accent: '#14b8a6',
    uploader: { title: '⚙️ 3PL & 標籤主資料庫' },
    useFontCss: true,
    showDate: false,
    showLabelType: true,
    highlight: 'homey',
    emptyStatus: 'no_print',
    emptyText: (item) => item.label_type,
    emptyBadgeStyle: { display: 'inline-block', padding: '6px 12px', background: '#f8fafc', color: '#94a3b8', borderRadius: '6px', fontWeight: 'bold', fontSize: '13px', border: '1px solid #e2e8f0' },
    printBtnStyle: { background: '#ccfbf1', color: '#0f766e', border: '1px solid #99f6e4', padding: '6px 16px', whiteSpace: 'nowrap', borderRadius: '6px', fontWeight: 'bold', cursor: 'pointer' },
    actionHeader: '操作狀態',
  },
};

// 🌟 每個 zone 各自一份 cache (key = endpoint),令切走再返時保留之前嘅解析結果
const ZONE_RESULT_CACHE = {};

function ThreePLPage({ config }) {
  const isMobile = useIsMobile();
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resultData, setResultData] = useState(() => ZONE_RESULT_CACHE[config.endpoint] || null);

  // 每次 resultData 變動,寫返入該 zone 嘅 cache
  // ⚠️ 故意 strip 走 font_css(嵌入式 base64 字體可以 ~19MB+,累積會搞到 browser OOM)
  useEffect(() => {
    if (resultData) {
      const { font_css: _ignore, ...slim } = resultData;
      ZONE_RESULT_CACHE[config.endpoint] = slim;
    } else {
      ZONE_RESULT_CACHE[config.endpoint] = null;
    }
  }, [config.endpoint, resultData]);

  const handleProcess = async () => {
    if (!file) { setError('請先選擇 PDF 檔案！'); return; }
    setLoading(true); setError(''); setResultData(null);
    const formData = new FormData(); formData.append('file', file);
    try {
      const response = await fetch(`${API_BASE_URL}${config.endpoint}`, { method: 'POST', body: formData });
      if (!response.ok) { const errData = await response.json(); throw new Error(errData.detail || '上傳或解析失敗'); }
      const data = await response.json(); setResultData(data);
    } catch (err) { setError(err.message); } finally { setLoading(false); }
  };

  const handleDownloadPDF = () => {
    if (resultData && resultData.download_url) { window.open(`${API_BASE_URL}${resultData.download_url}`, '_blank'); }
  };

  const handlePrint = async (htmlContent) => {
    if (!htmlContent) return;
    // 🌟 font_css 由全域 cache 取(/api/master/font-css fetch 一次共用),
    // 唔再依賴 resultData.font_css(已唔再喺 upload response 度返)
    const cssNeeded = htmlContent.includes('/* FONT_CSS_PLACEHOLDER */');
    const fontCss = cssNeeded ? await fetchFontCss() : '';
    const finalHtml = cssNeeded
      ? htmlContent.replace('/* FONT_CSS_PLACEHOLDER */', fontCss || '')
      : htmlContent;

    // 🎨 用隱藏 iframe 嚟打印(類似別人公司做法),print dialog 顯示嘅 URL 會係本頁,
    // 而唔係 about:blank tab。
    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.visibility = 'hidden';
    document.body.appendChild(iframe);

    let printed = false; // 🛡️ 防止 onload + setTimeout 兩次觸發 print()
    let cleanedUp = false;

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 500);
    };

    const doPrint = async () => {
      if (printed) return;
      printed = true;
      try {
        // 🌟 等 iframe 入面嘅 font 真正 download 完,先 trigger print。
        // 唔等嘅話 14MB syst.ttf 喺 Render 上要 ~10s 下載,print dialog
        // 會等到 timeout 然後被 cleanup 砍走,用戶見唔到任何 dialog。
        const winDoc = iframe.contentWindow?.document;
        if (winDoc?.fonts?.ready) {
          try { await winDoc.fonts.ready; } catch (e) {}
        }
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
      } catch (e) { console.error(e); }
      // 打印對話框關閉(印完或取消)後清走 iframe
      if (iframe.contentWindow) {
        iframe.contentWindow.onafterprint = cleanup;
      }
      // safety:30 秒安全網(夠時間 download font + 用戶睇 dialog)
      setTimeout(cleanup, 30000);
    };

    const doc = iframe.contentWindow.document;
    doc.open();
    doc.write(finalHtml);
    doc.close();

    if (cssNeeded) {
      // 有 embedded font,doPrint 自己會 await fonts.ready,立即觸發即可
      doPrint();
    } else {
      // 等 iframe load 完即時 print,有 printed flag 保護唔會 double-fire
      iframe.onload = doPrint;
      setTimeout(doPrint, 300); // safety fallback,如果 onload 因故唔觸發
    }
  };

  return (
    <div className="page-content">
      <div className="page-header"><h2>{config.title}</h2><p>{config.subtitle}</p></div>
      <div style={{ display: 'flex', gap: '20px', alignItems: 'flex-start', marginBottom: '25px', flexWrap: 'wrap' }}>
        <div style={{ flex: '1', minWidth: '300px', background: 'white', padding: '24px', borderRadius: '18px', border: '1px solid #eef2f6', boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
          <div style={{ fontSize: '13px', fontWeight: '700', color: 'var(--c-text-muted)', marginBottom: '12px', letterSpacing: '0.3px' }}>📄 上傳 Delivery Note</div>
          <input type="file" accept=".pdf" onChange={(e) => setFile(e.target.files[0])} style={{ width: '100%', marginBottom: '16px', fontSize: '14px' }} /><br />
          <button onClick={handleProcess} disabled={loading} style={{ background: loading ? '#94a3b8' : config.accent, color: 'white', padding: '12px 24px', borderRadius: '10px', border: 'none', fontWeight: '700', cursor: loading ? 'not-allowed' : 'pointer' }}>
            {loading ? '⏳ 解析中...' : '📄 開始解析 PDF'}
          </button>
          {error && <p style={{ color: '#dc2626', marginTop: '12px', fontWeight: 'bold', background: '#fef2f2', padding: '10px 12px', borderRadius: '8px' }}>❌ {error}</p>}
        </div>
        {/* 🔒 手機隱藏防止員工誤撳上傳資料庫 */}
        {!isMobile && config.uploader && (
          <DatabaseUploader title={config.uploader.title} infoUrl={`${API_BASE_URL}/api/master/info`} uploadUrl={`${API_BASE_URL}/api/master/upload`} />
        )}
      </div>
      {resultData && (
        <>
          <div style={{ display: 'flex', gap: '20px', marginBottom: '25px' }}>
            <div style={{ flex: '1', background: 'white', padding: '22px', borderRadius: '18px', border: '1px solid #eef2f6', boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
               <h3 style={{ marginBottom: '14px', color: 'var(--c-text)', fontSize: '17px', fontWeight: '700' }}>📊 處理摘要</h3>
               <p style={{ fontSize: '14.5px', color: 'var(--c-text-soft)', marginBottom: '14px' }}>有效解析筆數:<strong style={{ color: 'var(--c-text)', fontSize: '18px', marginLeft: '4px' }}>{resultData.summary.total_pages}</strong></p>
               <button onClick={handleDownloadPDF} style={{ background: '#f1f5f9', color: '#334155', padding: '11px 16px', borderRadius: '10px', border: '1px solid var(--c-border)', fontWeight: '700', cursor: 'pointer', width: '100%' }}>📥 下載清洗後的 PDF</button>
            </div>
            <div style={{ flex: '2', background: 'white', padding: '22px', borderRadius: '18px', border: '1px solid #eef2f6', boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
               <h3 style={{ marginBottom: '14px', color: 'var(--c-text)', fontSize: '17px', fontWeight: '700' }}>⚠️ 重複訂單檢測</h3>
               {resultData.summary.has_duplicates ? (
                  <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', padding: '10px' }}><p style={{ color: '#b91c1c', fontWeight: 'bold', marginBottom: '10px' }}>發現 {resultData.duplicates.length} 筆重複資料！</p><table style={{ width: '100%', fontSize: '13px', textAlign: 'left', borderCollapse: 'collapse' }}><thead><tr style={{ borderBottom: '1px solid #fca5a5' }}><th style={{ padding: '5px' }}>商品編號</th><th style={{ padding: '5px' }}>重複次數</th><th style={{ padding: '5px' }}>出現頁數</th></tr></thead><tbody>{resultData.duplicates.map((d, idx) => (<tr key={idx}><td style={{ padding: '5px', fontWeight: 'bold' }}>{d.Product_No}</td><td style={{ padding: '5px' }}>{d.Count}</td><td style={{ padding: '5px' }}>{d.Pages}</td></tr>))}</tbody></table></div>
               ) : ( <p style={{ color: '#15803d', fontWeight: 'bold', background: '#f0fdf4', padding: '10px', borderRadius: '8px' }}>✅ 未發現重複訂單</p> )}
            </div>
          </div>
          <div style={{ background: 'white', padding: '24px', borderRadius: '18px', border: '1px solid #eef2f6', boxShadow: '0 1px 3px rgba(15,23,42,0.04)' }}>
            <h3 style={{ marginBottom: '18px', color: 'var(--c-text)', fontSize: '17px', fontWeight: '700' }}>📋 標籤生成清單</h3>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '14px', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: '#f8fafc', borderBottom: '1px solid var(--c-border)', color: 'var(--c-text-soft)' }}>
                    <th style={{ padding: '12px' }}>序號</th>
                    <th style={{ padding: '12px' }}>商品編號</th>
                    <th style={{ padding: '12px', minWidth: '250px' }}>商品名稱</th>
                    <th style={{ padding: '12px' }}>商品條碼</th>
                    {config.showDate && <th style={{ padding: '12px' }}>日期</th>}
                    <th style={{ padding: '12px', textAlign: 'center' }}>數量</th>
                    {config.showLabelType && <th style={{ padding: '12px', textAlign: 'center' }}>標籤類型</th>}
                    <th style={{ padding: '12px', textAlign: 'center' }}>{config.actionHeader}</th>
                  </tr>
                </thead>
                <tbody>
                  {resultData.items.map((item, idx) => {
                    const isDup = resultData.duplicates.some(d => d.Product_No === item.Product_No);

                    const hbHighlight = config.highlight === 'hellobear' &&
                      (/[a-zA-Z]/.test(item.Barcode || "") || item.Product_No === item.Barcode);
                    const homeyHighlight = config.highlight === 'homey' &&
                      ["repack", "sku", "蟲", "food"].some(k => (item.label_type || "").toLowerCase().includes(k));

                    const rowBg = isDup ? '#fffbeb' : (hbHighlight ? '#fef08a' : 'transparent');
                    const hbText = hbHighlight ? '#ea580c' : 'inherit';
                    const homeyCell = homeyHighlight ? { backgroundColor: '#FFFFAA', color: '#B30000', fontWeight: 'bold' } : {};
                    const isEmpty = item.status === config.emptyStatus;

                    return (
                      <tr key={idx} style={{ borderBottom: '1px solid #f1f5f9', backgroundColor: rowBg, transition: 'background 0.2s' }}>
                        <td style={{ padding: '12px', color: '#94a3b8' }}>{idx + 1}</td>
                        <td style={{ padding: '12px', fontWeight: 'bold', color: hbText }}>{item.Product_No}</td>
                        <td style={{ padding: '12px', minWidth: '250px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: '1.6', color: hbText, fontWeight: hbHighlight ? 'bold' : 'normal', ...homeyCell }}>{item.Name}</td>
                        {config.highlight === 'hellobear' ? (
                          <td style={{ padding: '12px', fontFamily: 'monospace' }}>
                            <span style={{ background: hbHighlight ? '#fde047' : '#f1f5f9', padding: '4px 8px', borderRadius: '4px', color: hbText, fontWeight: hbHighlight ? 'bold' : 'normal' }}>{item.Barcode}</span>
                          </td>
                        ) : (
                          <td style={{ padding: '4px 8px', fontFamily: 'monospace', background: '#f1f5f9', borderRadius: '4px', margin: '8px' }}>{item.Barcode}</td>
                        )}
                        {config.showDate && <td style={{ padding: '12px', color: '#64748b' }}>{item.Date}</td>}
                        <td style={{ padding: '12px', fontWeight: 'bold', fontSize: '16px', textAlign: 'center', color: hbText }}>{item.Qty}</td>
                        {config.showLabelType && (
                          <td style={{ padding: '12px', textAlign: 'center', fontWeight: 'bold', ...(homeyHighlight ? { backgroundColor: '#FFFFAA', whiteSpace: 'nowrap', color: '#B30000' } : {}) }}>{item.label_type}</td>
                        )}
                        <td style={{ padding: '12px', textAlign: 'center' }}>
                          {isEmpty ? (
                            <span style={config.emptyBadgeStyle}>{config.emptyText(item)}</span>
                          ) : (
                            <button onClick={() => handlePrint(item.print_html)} style={config.printBtnStyle}>🖨️ 打印標籤</button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
function WelcomePage() {
  return (
    <div className="page-content" style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '60vh' }}>
      <div style={{ textAlign: 'center', padding: '40px 20px' }}>
        <div style={{ fontSize: '56px', marginBottom: '18px' }}>📦</div>
        <h1 style={{ fontSize: '32px', color: 'var(--c-text)', margin: '0 0 12px 0', fontWeight: '800', letterSpacing: '-0.6px' }}>
          Letech 3PL System
        </h1>
        <p style={{ fontSize: '16px', color: '#64748b', margin: 0, lineHeight: '1.6' }}>
          歡迎使用 — 請喺左邊選單揀功能開始
        </p>
      </div>
    </div>
  );
}

function DatabaseUploader({ title, infoUrl, uploadUrl }) {
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [dbInfo, setDbInfo] = useState({ name: '尚未載入', total: 0 });

  const fetchDbInfo = async () => {
    try {
      const res = await fetch(infoUrl);
      const data = await res.json();
      if (data.total_records > 0) {
        setDbInfo({ name: data.current_db_name, total: data.total_records });
      } else {
        setDbInfo({ name: '尚未載入', total: 0 });
      }
    } catch (err) { console.error(err); }
  };

  useEffect(() => { fetchDbInfo(); }, [infoUrl]);

  const handleUpload = async () => {
    if (!file) { setUploadMsg('⚠️ 請先選擇檔案！'); return; }
    setUploading(true); setUploadMsg('');
    const formData = new FormData(); formData.append('file', file);
    try {
      const response = await fetch(uploadUrl, { method: 'POST', body: formData });
      if (!response.ok) throw new Error('上傳失敗');
      const data = await response.json();
      setUploadMsg(`✅ 成功：${data.message}`); 
      setFile(null);
      fetchDbInfo(); 
    } catch (err) { setUploadMsg('❌ 上傳失敗！'); } finally { setUploading(false); }
  };

  return (
    <div style={{ width: '320px', background: 'white', padding: '20px', borderRadius: '16px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', border: '1px solid #e2e8f0', flexShrink: 0 }}>
      <h3 style={{ fontSize: '16px', marginBottom: '10px', color: '#0f172a' }}>{title}</h3>
      {dbInfo.total > 0 ? (
         <div style={{ marginBottom: '15px', padding: '10px', background: '#f0fdf4', borderRadius: '8px', border: '1px solid #bbf7d0' }}>
           <p style={{ margin: 0, fontSize: '13px', color: '#166534', fontWeight: 'bold', wordBreak: 'break-all' }}>✅ 目前檔案: {dbInfo.name}</p>
           <p style={{ margin: '4px 0 0 0', fontSize: '12px', color: '#15803d' }}>系統已記住 {dbInfo.total.toLocaleString()} 筆資料</p>
         </div>
      ) : ( <p style={{ fontSize: '13px', color: '#ef4444', fontWeight: 'bold', marginBottom: '15px' }}>⚠️ 尚未載入資料庫，請先上傳</p> )}
      <input type="file" accept=".csv, application/vnd.ms-excel, application/vnd.openxmlformats-officedocument.spreadsheetml.sheet, text/csv" onChange={(e) => setFile(e.target.files[0])} style={{ width: '100%', marginBottom: '15px', fontSize: '13px' }} />
      <button onClick={handleUpload} disabled={uploading} style={{ width: '100%', padding: '10px', borderRadius: '8px', background: uploading ? '#94a3b8' : '#3b82f6', color: 'white', border: 'none', fontWeight: 'bold', cursor: uploading ? 'not-allowed' : 'pointer' }}>{uploading ? '⏳ 資料上傳中...' : '確認更新資料庫'}</button>
      {uploadMsg && <div style={{ marginTop: '15px', padding: '10px', borderRadius: '8px', background: uploadMsg.includes('✅') ? '#f0fdf4' : '#fef2f2', color: uploadMsg.includes('✅') ? '#15803d' : '#b91c1c', fontSize: '13px', fontWeight: 'bold' }}>{uploadMsg}</div>}
    </div>
  );
}

// ================= 共用打印 helper(iframe + 唔再彈 about:blank) =================
// 🌟 全域 font_css cache — 由 /api/master/font-css 攞一次,所有 label print 共用
// 避免 upload response 帶 39MB 字體 base64 令 Render OOM
let _fontCssCache = null;
let _fontCssPromise = null;
async function fetchFontCss() {
  if (_fontCssCache !== null) return _fontCssCache;
  if (_fontCssPromise) return _fontCssPromise;
  _fontCssPromise = fetch(`${API_BASE_URL}/api/master/font-css`)
    .then(r => r.ok ? r.json() : { font_css: '' })
    .then(d => { _fontCssCache = d.font_css || ''; return _fontCssCache; })
    .catch(() => { _fontCssCache = ''; return ''; });
  return _fontCssPromise;
}

async function printHtmlInIframe(html, fontCss) {
  if (!html) return;
  // 如果 caller 冇傳 fontCss(新版 API),自動 fetch 共用 cache
  const css = fontCss || (html.includes('/* FONT_CSS_PLACEHOLDER */') ? await fetchFontCss() : '');
  const finalHtml = html.replace('/* FONT_CSS_PLACEHOLDER */', css || '');
  const iframe = document.createElement('iframe');
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' });
  document.body.appendChild(iframe);
  let printed = false;
  let cleanedUp = false;
  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    setTimeout(() => { if (iframe.parentNode) iframe.parentNode.removeChild(iframe); }, 500);
  };
  const doPrint = () => {
    if (printed) return;
    printed = true;
    try { iframe.contentWindow.focus(); iframe.contentWindow.print(); } catch (e) { console.error(e); }
    if (iframe.contentWindow) iframe.contentWindow.onafterprint = cleanup;
    setTimeout(cleanup, 5000);
  };
  const doc = iframe.contentWindow.document;
  doc.open(); doc.write(finalHtml); doc.close();
  iframe.onload = doPrint;
  setTimeout(doPrint, 300);
}

// ================= 🖨️ 標籤搜尋打印中心 =================
function LabelSearchPage() {
  const isMobile = useIsMobile();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [qtyMap, setQtyMap] = useState({});
  const [printingKey, setPrintingKey] = useState(null);
  // 🛡️ Race-condition 防護:每次搜尋遞增,只接受最新嗰次嘅 response
  const searchIdRef = useRef(0);
  // 🔫 連續 scan 支援:打印後自動清空 query + focus 返搜尋框
  const searchInputRef = useRef(null);

  const keyOf = (it) => it.Barcode || it.Product_No || it.Name;

  const handleSearch = async () => {
    if (!query.trim()) return;
    // 🚀 即時清空舊結果 + qty + error,避免「舊資料疊新資料」感覺
    setResults([]);
    setQtyMap({});
    setLoading(true);
    setError('');
    setHasSearched(true);
    const myId = ++searchIdRef.current;
    try {
      const res = await fetch(`${API_BASE_URL}/api/label_tool/search?q=${encodeURIComponent(query.trim())}`);
      if (!res.ok) throw new Error('搜尋失敗');
      const data = await res.json();
      // 若中途已有更新嘅搜尋(myId 過時),直接 ignore 呢次 response
      if (myId !== searchIdRef.current) return;
      // 🚀 只 keep master DB 入面真係有 label 資料嘅(冇 label 嘅完全唔顯示)
      const filtered = (data.results || []).filter(r => r.has_label_data);
      setResults(filtered);
      const initQty = {};
      // 用 idx 一齊做 key,避免 barcode 重複時撞 key
      filtered.forEach((r, idx) => { initQty[keyOf(r) + '__' + idx] = 1; });
      setQtyMap(initQty);
    } catch (err) {
      if (myId !== searchIdRef.current) return;
      setError(err.message); setResults([]);
    }
    finally {
      if (myId === searchIdRef.current) setLoading(false);
    }
  };

  const handleKey = (e) => { if (e.key === 'Enter') handleSearch(); };

  const handlePrint = async (item, rowKey) => {
    // rowKey 從 map 入面傳入(已含 idx,確保唯一)
    const qty = parseInt(qtyMap[rowKey] || 1, 10);
    if (!qty || qty < 1) { alert('請輸入有效數量'); return; }
    setPrintingKey(rowKey);
    try {
      const res = await fetch(`${API_BASE_URL}/api/label_tool/print`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barcode: item.Barcode || '', product_no: item.Product_No || '', qty })
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.detail || '打印失敗'); }
      const data = await res.json();
      await printHtmlInIframe(data.html, data.font_css);
      // 🔫 打印成功 → 清空搜尋框 + focus 返去,直接繼續 scan 下一件
      setQuery('');
      const refocus = () => searchInputRef.current?.focus();
      refocus();
      // 打印 dialog 關閉後 browser 先還返 focus 畀 page,補多兩下確保搶得返
      setTimeout(refocus, 300);
      setTimeout(refocus, 1000);
    } catch (err) { alert('❌ ' + err.message); }
    finally { setPrintingKey(null); }
  };

  const TYPE_BADGES = {
    food: { label: '🍱 Food Label', color: '#2563eb', bg: '#eff6ff' },
    health_food: { label: '💊 保健食品', color: '#7c3aed', bg: '#f5f3ff' },
    pet: { label: '🐾 Pet', color: '#c2410c', bg: '#ffedd5' },
    jelly: { label: '⚠️ Jelly 警告', color: '#b45309', bg: '#fef3c7' },
    insects: { label: '🐛 蟲蟲 Label', color: '#16a34a', bg: '#dcfce7' },
    caution: { label: '⚠️ Caution', color: '#dc2626', bg: '#fee2e2' },
  };

  return (
    <div className="page-content">
      <div className="page-header">
        <h2>🖨️ 標籤搜尋打印中心</h2>
        <p>搜尋產品(支援中文關鍵字)→ 一鍵自動打印標籤,Food + Jelly 會自動交替合併(同 Yummy 3PL 一樣)</p>
      </div>

      <div style={{ background: 'white', padding: '25px', borderRadius: '16px', boxShadow: '0 4px 6px rgba(0,0,0,0.05)', marginBottom: '20px' }}>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <input type="text" ref={searchInputRef} value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={handleKey}
            autoFocus
            placeholder="輸入中文名稱、條碼或商品編號...(例如:愛玉、果凍、4710626256410)"
            style={{ flex: '1', minWidth: '250px', padding: '14px 18px', fontSize: '16px', borderRadius: '12px', border: '2px solid #cbd5e1', outline: 'none' }} />
          <button onClick={handleSearch} disabled={loading}
            style={{ background: loading ? '#94a3b8' : '#3b82f6', color: 'white', padding: '14px 28px', borderRadius: '12px', border: 'none', fontWeight: 'bold', cursor: loading ? 'not-allowed' : 'pointer', fontSize: '16px' }}>
            {loading ? '⏳ 搜尋中...' : '🔍 搜尋'}
          </button>
        </div>
        <div style={{ marginTop: '10px', fontSize: '12px', color: '#64748b' }}>
          💡 搜尋資料來自下面嗰個「搜尋專用資料庫」,打印時用「3PL 主資料庫」嘅 label 資料
        </div>
        {error && <p style={{ color: '#dc2626', marginTop: '12px', fontWeight: 'bold' }}>❌ {error}</p>}
        {!loading && hasSearched && results.length === 0 && !error && (
          <p style={{ color: '#d97706', marginTop: '12px', fontWeight: 'bold' }}>⚠️ 搵唔到符合嘅產品</p>
        )}
      </div>

      {results.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '15px' }}>
          {results.map((item, idx) => {
            const k = keyOf(item) + '__' + idx;
            const isPrinting = printingKey === k;
            const types = item.label_types || [];
            const hasFood = types.includes('food');
            const hasJelly = types.includes('jelly');
            return (
              <div key={k} style={{ background: 'white', padding: '20px', borderRadius: '14px', boxShadow: '0 2px 6px rgba(0,0,0,0.04)', border: '1px solid #e2e8f0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '15px' }}>
                  <div style={{ flex: '1', minWidth: '300px' }}>
                    <div style={{ fontSize: '17px', fontWeight: '800', color: '#0f172a', marginBottom: '6px' }}>{item.Name || '(無名稱)'}</div>
                    <div style={{ display: 'flex', gap: '15px', flexWrap: 'wrap', fontSize: '13px', color: '#64748b' }}>
                      <span><strong>條碼:</strong> <span style={{ fontFamily: 'monospace', color: '#10b981' }}>{item.Barcode || '-'}</span></span>
                      {item.Product_No && <span><strong>編號:</strong> <span style={{ fontFamily: 'monospace', color: '#3b82f6' }}>{item.Product_No}</span></span>}
                    </div>
                    {/* 顯示有邊啲 label(info 用,唔係掣) */}
                    <div style={{ marginTop: '10px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {hasFood && hasJelly && (
                        <span style={{ background: '#ccfbf1', color: '#0f766e', padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold', border: '1px solid #0f766e33' }}>
                          🔁 自動 Food + Jelly 交替
                        </span>
                      )}
                      {types.filter(t => !(hasFood && hasJelly && (t === 'food' || t === 'jelly'))).map(t => {
                        const cfg = TYPE_BADGES[t] || { label: t, color: '#64748b', bg: '#f1f5f9' };
                        return (
                          <span key={t} style={{ background: cfg.bg, color: cfg.color, padding: '4px 10px', borderRadius: '6px', fontSize: '12px', fontWeight: 'bold', border: `1px solid ${cfg.color}33` }}>
                            {cfg.label}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <label style={{ fontSize: '14px', color: '#475569', fontWeight: 'bold' }}>數量:</label>
                    <input type="number" min="1" max="500" value={qtyMap[k] || 1}
                      onChange={(e) => setQtyMap({ ...qtyMap, [k]: e.target.value })}
                      style={{ width: '90px', padding: '10px', borderRadius: '8px', border: '2px solid #cbd5e1', textAlign: 'center', fontWeight: 'bold', fontSize: '15px', outline: 'none' }} />
                    <button onClick={() => handlePrint(item, k)} disabled={isPrinting}
                      style={{ background: isPrinting ? '#94a3b8' : '#10b981', color: 'white', border: 'none', padding: '12px 22px', borderRadius: '10px', fontWeight: 'bold', cursor: isPrinting ? 'not-allowed' : 'pointer', fontSize: '15px' }}>
                      {isPrinting ? '⏳ 生成中...' : '🖨️ 打印標籤'}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ⚙️ 搜尋資料庫上載器 — 原本喺智能查詢中心,嗰個頁面刪咗之後搬咗過嚟。
          呢個頁面搜尋靠 unified_api 嘅 load_search_db(),冇咗佢就換唔到新資料。
          🔒 手機隱藏防誤撳(同原本一樣)。 */}
      {!isMobile && (
        <div style={{ marginTop: '28px', maxWidth: '520px' }}>
          <DatabaseUploader
            title="⚙️ 搜尋專用資料庫"
            infoUrl={`${API_BASE_URL}/api/search/info`}
            uploadUrl={`${API_BASE_URL}/api/search/upload`}
          />
        </div>
      )}
    </div>
  );
}

// ================= ✏️ 自助 Repack Label =================
// 📍 地點 Label 選項 — 要加新地點,喺呢度 append 就得
const REPACK_LOCATIONS = ['青衣8/F', '青衣9/F', '觀塘', '屯門', '將軍澳', '上水'];

// 100×150mm 地點 label HTML(純前端生成,唔使 backend)
function buildLocationLabelHtml(text, orientation, qty) {
  const esc = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const rotClass = orientation === 'landscape' ? ' rot' : '';
  const single = `<div class="page"><div class="txt${rotClass}">${esc}</div></div>`;
  return `<html><head><style>
    @page { size: 100mm 150mm; margin: 0; }
    html, body { margin: 0; padding: 0; background: white; }
    .page { width: 100mm; height: 150mm; display: flex; align-items: center; justify-content: center; page-break-after: always; overflow: hidden; }
    .txt { font-family: -apple-system, 'PingFang TC', 'Microsoft JhengHei', 'Heiti TC', sans-serif; font-weight: 900; text-align: center; line-height: 1.1; font-size: 38mm; white-space: nowrap; }
    .txt.rot { transform: rotate(90deg); }
  </style></head><body>${single.repeat(qty)}
  <script>
    document.querySelectorAll('.txt').forEach(function(el) {
      var page = el.parentElement;
      var isRot = el.classList.contains('rot');
      var maxW = (isRot ? page.clientHeight : page.clientWidth) * 0.94;
      var maxH = (isRot ? page.clientWidth : page.clientHeight) * 0.92;
      var size = 38;
      while (size > 6) {
        el.style.fontSize = size + 'mm';
        var prev = el.style.transform;
        el.style.transform = 'none';
        var r = el.getBoundingClientRect();
        el.style.transform = prev;
        if (r.width <= maxW && r.height <= maxH) break;
        size -= 1;
      }
    });
  <\/script></body></html>`;
}

function LabelRepackPage() {
  const [mode, setMode] = useState('repack'); // 'repack' | 'barcode_only' | 'location'
  const [barcode, setBarcode] = useState('');
  const [name, setName] = useState('');
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(false);
  // 📍 地點 label state
  const [locText, setLocText] = useState('');
  const [customLoc, setCustomLoc] = useState('');
  const orientation = 'landscape'; // 統一橫向(字轉90°),唔畀揀

  const handlePrint = async () => {
    const nQty = parseInt(qty || 1, 10);
    if (!nQty || nQty < 1) { alert('請輸入有效數量'); return; }

    // 📍 地點 label — 純前端生成即印
    if (mode === 'location') {
      if (!locText.trim()) { alert('請揀一個地點(或自訂輸入)'); return; }
      setLoading(true);
      try {
        const html = buildLocationLabelHtml(locText.trim(), orientation, nQty);
        await printHtmlInIframe(html, '');
      } catch (err) { alert('❌ ' + err.message); }
      finally { setLoading(false); }
      return;
    }

    if (!barcode.trim()) { alert('請輸入 barcode'); return; }
    if (mode === 'repack' && !name.trim()) { alert('請輸入商品名稱(或切換到「純 Barcode」模式)'); return; }
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/label_tool/repack`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          barcode: barcode.trim(),
          name: name.trim(),
          qty: nQty,
          only_barcode: mode === 'barcode_only',
        })
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.detail || '打印失敗'); }
      const data = await res.json();
      printHtmlInIframe(data.html, data.font_css);
    } catch (err) { alert('❌ ' + err.message); }
    finally { setLoading(false); }
  };

  const tabStyle = (active) => ({
    flex: 1,
    padding: '14px',
    border: 'none',
    background: active ? '#7c3aed' : '#f1f5f9',
    color: active ? 'white' : '#475569',
    fontWeight: 'bold',
    fontSize: '15px',
    cursor: 'pointer',
    transition: 'all 0.2s',
  });

  return (
    <div className="page-content">
      <div className="page-header">
        <h2>✏️ 自助 Repack Label</h2>
        <p>自由輸入 Barcode 即時打印,可選「條碼 + 商品名」或「只條碼」兩種格式</p>
      </div>

      <div style={{ background: 'white', borderRadius: '16px', boxShadow: '0 4px 10px rgba(0,0,0,0.05)', maxWidth: '700px', overflow: 'hidden' }}>
        {/* 模式切換 Tab */}
        <div style={{ display: 'flex', borderBottom: '1px solid #e2e8f0' }}>
          <button onClick={() => setMode('repack')} style={tabStyle(mode === 'repack')}>
            📦 條碼 + 商品名
          </button>
          <button onClick={() => setMode('barcode_only')} style={tabStyle(mode === 'barcode_only')}>
            🔢 純 Barcode
          </button>
          <button onClick={() => setMode('location')} style={tabStyle(mode === 'location')}>
            📍 TV區Label
          </button>
        </div>

        <div style={{ padding: '30px' }}>
          {mode !== 'location' && (
          <div style={{ marginBottom: '20px' }}>
            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold', color: '#0f172a' }}>📊 Barcode(數字 / 字母)</label>
            <input type="text" value={barcode} onChange={(e) => setBarcode(e.target.value)}
              placeholder="例如 49568102370 67A"
              style={{ width: '100%', padding: '14px', borderRadius: '10px', border: '2px solid #cbd5e1', fontSize: '16px', fontFamily: 'monospace', outline: 'none', boxSizing: 'border-box' }} />
          </div>
          )}

          {mode === 'repack' && (
            <div style={{ marginBottom: '20px' }}>
              <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold', color: '#0f172a' }}>🏷️ 商品名稱(中/英都得)</label>
              <textarea value={name} onChange={(e) => setName(e.target.value)} rows={3}
                placeholder="例如:日本 Bitatto Okuchi 清新蜂膠便攜除菌漱口水 - 檸檬味 (11ml x 5條) x2"
                style={{ width: '100%', padding: '14px', borderRadius: '10px', border: '2px solid #cbd5e1', fontSize: '15px', lineHeight: '1.5', outline: 'none', boxSizing: 'border-box', resize: 'vertical' }} />
            </div>
          )}

          {mode === 'location' && (
            <>
              {/* 地點揀擇 */}
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold', color: '#0f172a' }}>📍 揀地點</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '10px' }}>
                  {REPACK_LOCATIONS.map((loc) => (
                    <button key={loc} onClick={() => { setLocText(loc); setCustomLoc(''); }}
                      style={{
                        padding: '14px 8px', borderRadius: '10px', fontSize: '16px', fontWeight: 'bold', cursor: 'pointer',
                        border: locText === loc ? '2px solid #7c3aed' : '2px solid #e2e8f0',
                        background: locText === loc ? '#7c3aed' : '#f8fafc',
                        color: locText === loc ? 'white' : '#334155',
                      }}>{loc}</button>
                  ))}
                </div>
                <div style={{ marginTop: '12px', display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <span style={{ fontSize: '13px', color: '#64748b', whiteSpace: 'nowrap' }}>✏️ 自訂:</span>
                  <input type="text" value={customLoc}
                    onChange={(e) => { setCustomLoc(e.target.value); setLocText(e.target.value); }}
                    placeholder="輸入其他地點(例如:元朗)"
                    style={{ flexGrow: 1, minWidth: 0, padding: '10px 14px', borderRadius: '10px', border: `2px solid ${customLoc ? '#7c3aed' : '#e2e8f0'}`, fontSize: '15px', outline: 'none' }} />
                </div>
              </div>

              {/* Sample 預覽 */}
              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold', color: '#0f172a' }}>👀 Sample 預覽(100mm × 150mm)</label>
                <div style={{ display: 'flex', justifyContent: 'center', padding: '16px', background: '#f1f5f9', borderRadius: '12px' }}>
                  <div style={{
                    width: '160px', height: '240px', background: 'white',
                    border: '2px dashed #94a3b8', borderRadius: '4px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.08)',
                  }}>
                    {locText.trim() ? (() => {
                      // 估算 preview font:CJK 當 1 格,英數當 0.6 格
                      const units = [...locText.trim()].reduce((s, ch) => s + (/[㐀-鿿＀-￯]/.test(ch) ? 1 : 0.6), 0) || 1;
                      const mainAxisPx = orientation === 'landscape' ? 226 : 150;
                      const fs = Math.max(14, Math.min(64, mainAxisPx * 0.94 / units));
                      return (
                        <div style={{
                          fontWeight: 900, textAlign: 'center', lineHeight: 1.15,
                          fontSize: `${fs}px`, whiteSpace: 'nowrap',
                          transform: orientation === 'landscape' ? 'rotate(90deg)' : 'none',
                          fontFamily: "-apple-system, 'PingFang TC', 'Microsoft JhengHei', sans-serif",
                        }}>{locText.trim()}</div>
                      );
                    })() : (
                      <span style={{ color: '#cbd5e1', fontSize: '13px' }}>揀咗地點就見到 sample</span>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}

          <div style={{ marginBottom: '25px' }}>
            <label style={{ display: 'block', marginBottom: '8px', fontWeight: 'bold', color: '#0f172a' }}>🔢 打印數量</label>
            <input type="number" min="1" max="500" value={qty} onChange={(e) => setQty(e.target.value)}
              style={{ width: '120px', padding: '14px', borderRadius: '10px', border: '2px solid #cbd5e1', fontSize: '16px', textAlign: 'center', fontWeight: 'bold', outline: 'none' }} />
          </div>

          <button onClick={handlePrint} disabled={loading}
            style={{ background: loading ? '#94a3b8' : '#7c3aed', color: 'white', padding: '15px 40px', borderRadius: '12px', border: 'none', fontWeight: 'bold', fontSize: '16px', cursor: loading ? 'not-allowed' : 'pointer', width: '100%' }}>
            {loading ? '⏳ 生成中...' : '🖨️ 即時打印'}
          </button>

          <div style={{ marginTop: '20px', padding: '15px', background: '#f8fafc', borderRadius: '10px', fontSize: '13px', color: '#64748b' }}>
            {mode === 'repack' ? (
              <>ℹ️ <strong>Repack label</strong>:70mm × 50mm,自動生成 Code128 條碼圖 + 條碼數字 + 商品名。</>
            ) : mode === 'barcode_only' ? (
              <>ℹ️ <strong>純 Barcode label</strong>:70mm × 50mm,大尺寸條碼圖 + 條碼數字(18pt),冇商品名,適合純標識用。</>
            ) : (
              <>ℹ️ <strong>TV區Label</strong>:100mm × 150mm,超大字自動填滿一行,統一橫向(字轉 90°,label 打側讀)。</>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// 🌟 字體下載 progress hook — 用 fetch + ReadableStream 抓即時進度
function useFontPreload() {
  // null = 未開始 / 已 cache 唔需顯示;0–100 = 下載中;'done' = 啱啱完成準備 fade out
  const [state, setState] = useState(null);

  useEffect(() => {
    let cancelled = false;
    let timer;

    (async () => {
      // 先把細嘅 font_css 拎到(<1KB)
      fetchFontCss();
      try {
        const url = `${API_BASE_URL}/api/master/font/syst.ttf`;
        // 用 force-cache 配合 cache 行為:如果 browser 已經 cache 過,fetch 即時 return
        const t0 = performance.now();
        const res = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (!res.ok || !res.body) { setState(null); return; }

        const total = parseInt(res.headers.get('Content-Length') || '0', 10);
        const reader = res.body.getReader();
        let received = 0;

        // 如果 cache hit,內容會極快讀完;200ms 內讀晒就索性唔顯示 progress
        const fastFinish = total > 0 && total < 2 * 1024 * 1024;
        if (!fastFinish) setState(0);

        while (true) {
          const { done, value } = await reader.read();
          if (done || cancelled) break;
          received += value.length;
          if (total > 0) {
            const pct = Math.min(99, Math.round((received / total) * 100));
            // 過咗 200ms 仲未完先開始畫 UI(避免閃)
            if (state === null && performance.now() - t0 > 200) setState(pct);
            else if (state !== null) setState(pct);
          }
        }
        if (cancelled) return;
        setState('done');
        timer = setTimeout(() => { if (!cancelled) setState(null); }, 1500);
      } catch (e) {
        console.error('[font preload]', e);
        if (!cancelled) setState(null);
      }
    })();

    return () => { cancelled = true; if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return state;
}

function FontPreloadOverlay({ state }) {
  if (state === null) return null;
  const isDone = state === 'done';
  const pct = isDone ? 100 : (state || 0);
  return (
    <div style={{
      position: 'fixed', bottom: '20px', right: '20px',
      background: 'white', border: '1px solid #e2e8f0',
      borderRadius: '12px', padding: '12px 16px',
      boxShadow: '0 10px 25px rgba(0,0,0,0.12)',
      minWidth: '240px', zIndex: 9999,
      fontFamily: 'sans-serif', fontSize: '13px',
      animation: 'fadein 0.2s ease',
    }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
        <span style={{ fontWeight: 'bold', color: isDone ? '#15803d' : '#0f172a' }}>
          {isDone ? '✅ 字體已準備好' : '⏳ 載入中文字體中…'}
        </span>
        <span style={{ color: '#64748b', fontFamily: 'monospace', fontWeight: 'bold' }}>{pct}%</span>
      </div>
      <div style={{
        height: '6px', borderRadius: '999px',
        background: '#e2e8f0', overflow: 'hidden',
      }}>
        <div style={{
          height: '100%', width: `${pct}%`,
          background: isDone ? '#16a34a' : 'linear-gradient(90deg, #3b82f6, #60a5fa)',
          transition: 'width 0.2s ease',
        }} />
      </div>
      {!isDone && (
        <div style={{ fontSize: '11px', color: '#94a3b8', marginTop: '6px' }}>
          首次載入需要等下,之後永久 cache 唔再下載
        </div>
      )}
    </div>
  );
}

function Warehouse() {
  const fontState = useFontPreload();
  return (
    <>
      <FontPreloadOverlay state={fontState} />
      <div className="app-container">
        <Sidebar />
        <div className="main-content">
          <Routes>
            <Route path="/" element={<WelcomePage />} />
            <Route path="/yummy" element={<ThreePLPage key="yummy" config={THREE_PL_CONFIGS.yummy} />} />
            <Route path="/anymall" element={<ThreePLPage key="anymall" config={THREE_PL_CONFIGS.anymall} />} />
            <Route path="/hellobear" element={<ThreePLPage key="hellobear" config={THREE_PL_CONFIGS.hellobear} />} />
            <Route path="/homey" element={<ThreePLPage key="homey" config={THREE_PL_CONFIGS.homey} />} />
            <Route path="/label-search" element={<LabelSearchPage />} />
            <Route path="/label-repack" element={<LabelRepackPage />} />
            <Route path="/inspection" element={<InspectionHub />} />
            <Route path="/inspection/history" element={<InspectionHistory />} />
            <Route path="/inspection/anymall" element={<InspectionZone zoneName="Anymall" />} />
            <Route path="/inspection/hellobear" element={<InspectionZone zoneName="Hello Bear" />} />
            <Route path="/inspection/yummy" element={<InspectionZone zoneName="Yummy" />} />
            <Route path="/inspection/homey" element={<InspectionZone zoneName="Homey" />} />
            {/* 刪咗嘅頁面(智能查詢中心 / Bin Location / 輪盤)同打錯嘅網址 → 帶返首頁。
                唔加嘅話,有人 bookmark 咗舊網址就淨係見到一片空白,以為個系統壞咗。 */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </div>
      </div>
    </>
  );
}

function App() {
  return <Router><Routes>
    <Route path="/mission" element={<Mission api={API_BASE_URL} />} />
    <Route path="/my-tasks" element={<Mission api={API_BASE_URL} personal />} />
    <Route path="*" element={<Warehouse />} />
  </Routes></Router>;
}
export default App;