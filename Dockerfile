FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js outreach.js outreach.html outreach-profile.txt outreach-routes.json creators.js creators.html ideas.js today.js center.js center.html shell.css shell.js index.html ./
COPY center-data ./center-data
ENV NODE_ENV=production
EXPOSE 8080
CMD ["node", "server.js"]
