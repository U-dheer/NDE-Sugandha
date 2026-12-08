FROM alpine:3.19
RUN apk add --no-cache postgresql15-client rclone bash tzdata
COPY entrypoint.sh /entrypoint.sh
COPY scripts/restore.sh /restore.sh
RUN chmod +x /entrypoint.sh /restore.sh
ENTRYPOINT ["/entrypoint.sh"]
