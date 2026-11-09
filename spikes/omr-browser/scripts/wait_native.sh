#!/bin/sh
# wait until native run log shows TOTAL or a Traceback
while ! tr -d '\000' < "$1" | grep -aq "TOTAL\|Traceback"; do sleep 5; done
