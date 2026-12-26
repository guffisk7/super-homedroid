@echo off
rem Undoes connect-phone.cmd, which lies beside this file: signs the runner off at GitHub and deletes its folder.
call "%~dp0connect-phone.cmd" remove
