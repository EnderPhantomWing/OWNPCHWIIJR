@echo off
cd /d "%~dp0.."
if not exist data mkdir data
python scripts\decrypt_ijr_db.py -a cpul -o data\cpus_db.json
python scripts\decrypt_ijr_db.py -a gpul -o data\gpus_db.json
python scripts\decrypt_ijr_db.py -a socl -o data\socs_db.json
echo download and decrypt complete
