# Letech Mission 倉務任務管理

## 入口與每日安排

- 主管及 FT 從側欄進入 `/mission`。首次設定需要設定碼。主管建立員工，名字不可重複，重名請加英文名或編號。FT 使用主管設定的管理密碼，最少 12 個字元。登入後可在通知中心設定通行密鑰。
- 主管在「今日任務」選日期，填寫開始、預計完成、最遲完成、人數、負責人、技能及工作說明。「任務排程」可拖動或按箭頭排序。排序不改時間。需要上一組結案才開始，請設定前置任務。開始時間用作提醒，已當值且沒有前置限制的同事可以提早開始。
- 「任務範本」儲存所選日期的工作清單。選定星期幾後，當日首次排程檢查或開啟當日工作時自動加入一次。亦可提前手動套用、複製前一日，或在報告將未完成工作複製到今天或翌日。複製會清空進度、人手、檢測碼，保留所選清單內的前置關係。編輯範本會用所選日期的完整工作清單覆寫。
- FT 在「人手調配」勾選當日上班人員及更次，按技能及時間表分配。以香港時間計，每人每日一段更次，同日結束。跨午夜工作請分兩日安排。更次必須涵蓋預計工作時間。先取消分配再移除出勤。FT 可以新增臨時工作及修改自己建立的工作，主管可修改所有未結案工作。
- PT 用自己手機開 `/my-tasks`。iPhone 如需推送，先用 Safari 分享至主畫面，再從主畫面圖示開啟及綁定。首次當值輸入名字，向 FT 展示四位確認碼。FT 在「員工管理」當面核對本人及確認碼後才批准。五分鐘內有效。PT 只見自己工作、同組名字、通知及個人紀錄。
- PT 每個帳戶限一個有效瀏覽器登入，最長 180 日，並非硬件鎖。同一瀏覽器重新開頁會保留登入。下班鎖定工作，毋須每日登出。PT 日常登出會暫停推送，在原瀏覽器當值時可輸入名字重新登入。公用裝置請選解除綁定。換機、清除網站資料或換瀏覽器，請 FT 先解除舊綁定。遺失手機即解除綁定。未當值或已有綁定時的新申請被攔截並通知管理人員，異常申請本身不能證明有人冒認。
- PT 可確認、開始、完成、回報問題及切換午飯。未帶手機可由 FT 代操作。全組完成後由 FT 或主管確認結案，缺人、過限期或代結案須填原因。「歷史及報告」按日顯示人時、準時率、缺人時段和最近 500 項操作。人時按開始至個人完成或整組結案計，未扣午飯，不能用作出糧紀錄。
- 關聯 3PL 時選區域並填五位任務碼。未結案時約每 20 秒同步一次。預計剩餘時間按排程開始後的平均掃描速度估算。一般工作約每 10 秒同步。
- 管理帳戶限一個有效登入，12 小時後要重新登入，重新登入後在通知中心再次啟用推送。電視看板使用現有管理登入，請在受控電腦投放，避免將有操作權限的裝置留在公用地方。Mission 權限只適用於本模組，舊有 3PL、首頁及打印頁維持原有存取方式。

## 每週排程與發佈

- 主管在「每週排程」選擇星期一至日其中一天，建立任務、排次序及安排更次。每次確認修改均儲存到該日草稿，只有主管可見。「今日任務」、「任務排程」及「人手調配」仍直接修改正式安排。
- 「複製上週任務」按星期將上週正式任務加入本週尚未過去的日期，保留原有安排，不帶入舊更次、PT 分配、進度或檢測碼。
- 可按「發佈當日」或「發佈全週草稿」。未齊人亦可發佈，FT 可於當日核對出勤後再調配。若正式安排或進度在編輯期間有改動，系統會阻止覆蓋。請先記下草稿修改，再捨棄衝突日草稿，按最新正式安排重建。
- 沿用現有 Mission 資料表，毋須額外執行 SQL。

## 上線設定

從 backend 目錄執行。使用與正式後端相同的 Python 環境。

```sh
python -m pip install -r requirements.txt
python -m mission.keys
```

第二行只需執行一次，會在本機建立已被 Git 忽略的 `mission.env`，不會覆寫已有檔案。妥善保存並將內容逐項加入 Render 的後端環境變數。此檔不會自動載入。不要傳送私鑰、密碼或資料庫連線字串到聊天、GitHub 或 Vercel 前端。

| 後端變數 | 內容 |
| --- | --- |
| MISSION_DATABASE_URL | Supabase Connect 的 PostgreSQL URI，建議用與後端同區域的 pooler，帶 sslmode=require，密碼特殊字元要 URL 編碼。不可用 SUPABASE_URL 或 REST API key |
| MISSION_SETUP_KEY | 由 mission.keys 產生，首次建立主管後可移除 |
| MISSION_CRON_KEY | 由 mission.keys 產生，與雲端排程使用同一值 |
| MISSION_VAPID_PUBLIC、MISSION_VAPID_PRIVATE | 由 mission.keys 產生，須成對保留。更換後需重新訂閱推送 |
| MISSION_VAPID_SUBJECT | mailto: 加上實際維護人員的電郵地址 |
| MISSION_ORIGIN | 正式前端 HTTPS 網址，只含協定及域名，用於通行密鑰 |

首次存取會建立私有 mission schema 和 docs、events、notes 三個資料表。使用專用 PostgreSQL 角色，需有連線、建立 schema 及管理該 schema 的權限。不要將 mission 加到公開 Data API。亦可在同一環境執行 `python -m mission.store` 預先初始化。無需更改 inspection_items。

前端沿用 VITE_API_BASE 或專案預設 Render 地址。發佈前後端後，開啟 `/mission`，用設定碼建立唯一主管，並保存管理密碼。主管如已登入，可透過編輯自己更新密碼，重設會清除通行密鑰及登入。

## 每分鐘排程

二選一即可。排程不依賴 Windows 爬蟲或瀏覽器。

1. 使用有相同後端環境變數的排程服務，在 backend 目錄每分鐘執行一次 `python -m mission.reminders`。
2. 或在 Supabase 開啟 pg_cron、pg_net 及 Vault，在 Vault 新增名為 mission_cron_key 的秘密，值與 MISSION_CRON_KEY 相同。核對下方網址是自己的 Render 後端，再於 SQL Editor 執行一次。

```sql
select cron.schedule('letech-mission-minute', '* * * * *', $job$
  select net.http_post(
    url := 'https://letech-pro.onrender.com/api/mission/tick',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'Authorization','Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name='mission_cron_key')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 50000
  );
$job$);
```

預設開始前 10 分鐘準備，到時提醒開始，遲 5 分鐘未開始通知負責人，預計完成前 15 分鐘提醒進度。午飯中或前置未完成會暫停個人排程提醒。到預計完成時間仍未結案會提醒負責人，最遲完成時間再通知主管。未指定負責人時通知所有管理人員。每項工作可獨立設定提前分鐘。確認正式分配或發佈草稿時，系統會即時嘗試推送給當值的新成員。未來日期的分配會等到當日上班才通知 PT。未當值、未登入或未訂閱的 PT 在符合條件後按分鐘補發，已確認、取消、結案或過限期則停止補發。每位未確認成員每分鐘可手動重發一次。推送服務已接收並不代表員工已讀。推送只送往有效登入，PT 限當值期間。通知中心保留最近 100 則站內訊息。

**驗收**　確認管理頁沒有「排程未連線」警示，再用兩部裝置實測出勤、核對、分配及訂閱。關閉頁面等候測試推送，並核對開始、逾時和解除綁定。推送需要裝置允許通知和網絡，作業系統省電、靜音或伺服器休眠可造成延遲。排程超過三分鐘未運行會在管理頁警示。若無通知，檢查雲端排程回應及操作紀錄中的推送失敗狀態。

## 本機驗證

在 backend 目錄執行 `python -m unittest discover -s tests -p test_mission.py -v`。測試強制使用臨時 SQLite，模擬時鐘及推送服務。獨立試用可用以下方式啟動，請確保沒有配置正式資料庫或排程。

```sh
set -a
. ./mission.env
set +a
export MISSION_DATABASE_URL=''
export MISSION_SQLITE="$(mktemp)"
python -m uvicorn mission.api:app --port 8001
```

另一個終端機在 frontend 目錄執行 `VITE_API_BASE=http://127.0.0.1:8001 npm run dev -- --port 5173`，開啟 http://localhost:5173/mission 。獨立試用只測 Mission，請勿關聯正式 3PL 任務。SQLite 僅供本機測試。
