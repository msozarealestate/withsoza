"use strict";

const { handleHomesRequest } = require("../lib/homes-proxy");

module.exports = async function handler(req, res) {
  return handleHomesRequest(req, res);
};
