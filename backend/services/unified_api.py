from fastapi import APIRouter, UploadFile, File, HTTPException
import os
import pandas as pd

# ==============================================================================
# 🔍 搜尋資料庫 — 畀「標籤搜尋打印」用 (load_search_db) + 上載／查狀態端點
#    註:原本嘅「智能查詢中心」(/api/search/?q= 同 DEAR 庫存查詢) 已經移除,
#    但呢個 module 要留低,因為 label_tool_api 靠 load_search_db() 搵貨。
# ==============================================================================
search_router = APIRouter()
DATA_DIR = "data"
os.makedirs(DATA_DIR, exist_ok=True)

SEARCH_DB_NAME_FILE = os.path.join(DATA_DIR, "search_db_name.txt")
_search_cache = None
_search_mtime = 0

def get_search_db_path():
    for ext in ['.csv', '.xlsx', '.xls']:
        p = os.path.join(DATA_DIR, f"search_data{ext}")
        if os.path.exists(p):
            return p
    # 🌟 本地冇 → 試由 Supabase Storage restore(Render redeploy 後自動回復)
    from services.storage_backup import restore_one_of
    candidates = [
        (os.path.join(DATA_DIR, f"search_data{ext}"), f"search/search_data{ext}")
        for ext in ['.csv', '.xlsx', '.xls']
    ]
    return restore_one_of(candidates)

def load_search_db():
    global _search_cache, _search_mtime
    db_path = get_search_db_path()
    if not db_path: 
        return None
    
    current_mtime = os.path.getmtime(db_path)
    
    if _search_cache is None or current_mtime != _search_mtime:
        _search_mtime = current_mtime
        try: _search_cache = pd.read_csv(db_path, dtype=str, encoding='utf-8-sig')
        except:
            try: _search_cache = pd.read_csv(db_path, dtype=str, encoding='big5')
            except:
                try: _search_cache = pd.read_excel(db_path, dtype=str)
                except: return None
        
        if _search_cache is not None:
            _search_cache = _search_cache.fillna("")
            _search_cache['_combined_search_text'] = _search_cache.astype(str).agg(' '.join, axis=1).str.lower()
                
    return _search_cache

@search_router.get("/info")
async def get_search_info():
    db_path = get_search_db_path()
    if not db_path:
        return {"total_records": 0, "current_db_name": "尚未載入"}
    
    df = load_search_db()
    if df is not None:
        display_name = os.path.basename(db_path)
        # 🌟 試由 Supabase Storage restore 返 display name(redeploy 後失蹤嘅話)
        if not os.path.exists(SEARCH_DB_NAME_FILE):
            from services.storage_backup import restore_from_storage
            restore_from_storage(SEARCH_DB_NAME_FILE, "search/search_db_name.txt")
        if os.path.exists(SEARCH_DB_NAME_FILE):
            with open(SEARCH_DB_NAME_FILE, "r", encoding="utf-8") as f:
                display_name = f.read().strip()

        return {"total_records": len(df), "current_db_name": display_name}
    return {"total_records": 0, "current_db_name": "檔案格式錯誤"}

@search_router.post("/upload")
async def upload_search_db(file: UploadFile = File(...)):
    try:
        file_ext = os.path.splitext(file.filename)[1].lower()
        if file_ext not in ['.csv', '.xlsx', '.xls']: file_ext = '.csv'
        save_path = os.path.join(DATA_DIR, f"search_data{file_ext}")
        
        for ext in ['.csv', '.xlsx', '.xls']:
            old_file = os.path.join(DATA_DIR, f"search_data{ext}")
            if os.path.exists(old_file): os.remove(old_file)

        content = await file.read()
        with open(save_path, "wb") as f:
            f.write(content)

        with open(SEARCH_DB_NAME_FILE, "w", encoding="utf-8") as f:
            f.write(file.filename)

        # 🌟 鏡像備份去 Supabase Storage(+ 埋 SEARCH_DB_NAME_FILE 等個顯示名都保留)
        from services.storage_backup import upload_to_storage
        upload_to_storage(save_path, f"search/{os.path.basename(save_path)}")
        upload_to_storage(SEARCH_DB_NAME_FILE, "search/search_db_name.txt")

        global _search_cache, _search_mtime
        _search_cache = None
        _search_mtime = 0

        return {"message": "搜尋專用資料庫已成功更新！(同時備份至 Supabase Storage)"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
