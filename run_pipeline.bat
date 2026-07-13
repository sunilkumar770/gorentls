@echo off
REM Run GoRentls SEO Pipeline using Python from PATH
REM Usage: run_pipeline.bat
cd /d "%~dp0"
python seo\scripts\seo_coordinator.py --full
