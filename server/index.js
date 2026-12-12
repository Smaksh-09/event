const express = require('express');
const { configureApp } = require('./src/app');

module.exports = configureApp(express());
