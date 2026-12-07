#!/usr/bin/env bash
# Apaga y borra la base descartable de las pruebas E2E.
docker rm -f acalud-e2e-pg >/dev/null 2>&1 || true
