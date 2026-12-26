@echo off
cd /d "%~dp0.."
python scripts\export_db_xlsx.py data\cpus_db_formatted.json cpus_db.xlsx
python scripts\export_db_xlsx.py data\gpus_db_formatted.json gpus_db.xlsx
python scripts\export_db_xlsx.py data\socs_db_formatted.json socs_db.xlsx
echo json to xlsx complete
